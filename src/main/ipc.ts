import { createToolRegistry } from './tools'
import { runToolChat } from './tool-chat'
import { toolPreferences, supportsStructuredTools, type ToolMessage } from '@shared/tools'
import { thinkingParams } from '@shared/thinking'
import { ConversationStore } from './conversations'
import type { Conversation } from '@shared/conversations'
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import type { Backend, HFGgufMeta, ImageGenParams, ModelEntry, SdBackend, SearchOptions, ServerStartOptions, Settings, TorchBackend } from '@shared/types'
import { L } from '@shared/i18n'
import type { TranslationModelId } from '@shared/translation'
import type { ComponentManager } from './components'
import type { DownloadManager } from './downloads'
import type { HfClient } from './hf'
import { copyFile, mkdir } from 'node:fs/promises'
import type { VideoManager } from './video'
import type { VideoRequest } from '@shared/video'
import type { ImageGenManager } from './imagegen'
import { generateApiKey, type LanServer } from './lan'
import type { LibraryManager } from './library'
import type { PythonRuntime } from './python'
import type { RuntimeManager } from './runtime'
import type { SdRuntimeManager } from './sdcpp'
import type { ServerManager } from './server'
import type { SettingsStore } from './settings'
import type { TranslationManager } from './translate'
import { backendOptions } from './runtime'
import { sdBackendOptions } from './sdcpp'
import { StatsSampler } from './stats'
import { getSystemInfo } from './system'

export interface IpcContext {
  getWindow: () => BrowserWindow | null
  settings: SettingsStore
  hf: HfClient
  downloads: DownloadManager
  runtime: RuntimeManager
  python: PythonRuntime
  sd: SdRuntimeManager
  videos: VideoManager
  images: ImageGenManager
  components: ComponentManager
  translation: TranslationManager
  server: ServerManager
  /** 翻訳モデル用の 2 つ目のサーバー */
  helper?: ServerManager
  library: LibraryManager
  /** サーバーモード (外部からのリクエストの入口) */
  lan: LanServer
  /** 設定が変わったとき (サーバーモード・トレイ常駐の反映) */
  onSettingsChanged: () => Promise<void>
}

export function registerIpc(ctx: IpcContext): void {
  const { getWindow, settings, hf, downloads, runtime, python, sd, images, videos, components, translation, server, helper, library, lan, onSettingsChanged } = ctx
  const send = (channel: string, ...args: unknown[]) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
  }

  const conversations = new ConversationStore(app.getPath('userData'))
  ipcMain.handle('conversations:menu', () => new Promise<'rename' | 'delete' | null>((resolve) => {
    const win = getWindow()
    if (!win || win.isDestroyed()) { resolve(null); return }
    let action: 'rename' | 'delete' | null = null
    const menu = Menu.buildFromTemplate([
      { label: L('名前を変更', 'Rename'), click: () => { action = 'rename' } },
      { label: L('削除', 'Delete'), click: () => { action = 'delete' } },
    ])
    // Finish dismissing the native menu before opening a confirmation dialog.
    menu.popup({ window: win, callback: () => resolve(action) })
  }))
  ipcMain.handle('conversations:list', () => conversations.list())
  ipcMain.handle('conversations:load', (_e, id: string) => conversations.load(id))
  ipcMain.handle('conversations:save', (_e, c: Conversation) => conversations.save(c))
  ipcMain.handle('conversations:rename', (_e, id: string, title: string) => conversations.rename(id, title))
  ipcMain.handle('conversations:delete', async (_e, id: string) => {
    const win = getWindow()
    const conversation = conversations.load(id)
    if (!win || win.isDestroyed() || !conversation) return false
    // A parented native dialog avoids window.confirm() leaving Windows input unfocused.
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: L('会話を削除', 'Delete conversation'),
      message: L(`「${conversation.title}」を削除しますか?`, `Delete "${conversation.title}"?`),
      buttons: [L('キャンセル', 'Cancel'), L('削除', 'Delete')],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (!win.isDestroyed()) win.webContents.focus()
    if (response !== 1) return false
    conversations.delete(id)
    return true
  })

  // Tools are reachable only through the owning desktop window, never the LAN gateway.
  const registry = createToolRegistry()
  const sessions = new Map<string, { controller: AbortController; modelId: string }>()
  ipcMain.handle('tools:list', () => registry.definitions())
  ipcMain.handle('tools:cancel', (event, id: string) => {
    if (getWindow()?.webContents === event.sender && event.senderFrame === event.sender.mainFrame) sessions.get(id)?.controller.abort()
  })
  server.on('status', (status) => {
    for (const session of sessions.values()) if (status.state !== 'running' || status.modelId !== session.modelId) session.controller.abort()
  })
  ipcMain.handle('tools:start', async (event, request: { id: string; modelId: string; messages: ToolMessage[] }) => {
    if (getWindow()?.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) throw new Error('Desktop tools are not available to this sender')
    if (!request || !/^[a-f0-9-]{36}$/.test(request.id) || sessions.size) throw new Error('Invalid or busy tool session')
    const status = server.getStatus()
    if (status.state !== 'running' || !status.port || status.engine === 'sdcpp' || status.modelId !== request.modelId) throw new Error('Chat model changed or is not running')
    if (!Array.isArray(request.messages) || request.messages.length > 256 || JSON.stringify(request.messages).length > 8 * 1024 * 1024) throw new Error('Chat context is too large')
    if (request.messages.some((m) => !m || !['user', 'assistant', 'tool'].includes(m.role))) throw new Error('Invalid chat roles')
    const controller = new AbortController()
    const onDestroyed = () => controller.abort()
    event.sender.once('destroyed', onDestroyed)
    sessions.set(request.id, { controller, modelId: request.modelId })
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5 * 60 * 1000)])
    try {
      const settingsNow = settings.get()
      const preferences = toolPreferences(settingsNow.tools)
      if (preferences.enabled && registry.definitions(preferences.enabledTools).length) {
        const response = await fetch(`http://127.0.0.1:${status.port}/props`, { signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]) })
        const props = await response.json() as { tool_calling?: boolean; chat_template_caps?: { supports_tool_calls?: boolean } }
        const supported = response.ok && supportsStructuredTools(status.engine, props)
        if (!supported) throw new Error(L('このモデルまたはサーバーは構造化ツール呼び出しをサポートしていません。ツールを無効にするか、対応するモデル・テンプレートを使用してください。', 'This model/server does not advertise structured tool calling. Disable tools or use a compatible model and template.'))
      }
      const system = settingsNow.systemPrompt.trim()
      const result = await runToolChat({ id: request.id, registry, preferences, signal,
        url: `http://127.0.0.1:${status.port}/v1/chat/completions`,
        messages: [...(system ? [{ role: 'system' as const, content: system }] : []), ...request.messages],
        parameters: { temperature: settingsNow.temperature, max_tokens: settingsNow.maxTokens, ...thinkingParams(settingsNow.thinkingMode) },
        emit: (update) => { if (!event.sender.isDestroyed()) event.sender.send('tools:event', update) },
      })
      return { ...result, messages: result.messages.filter((m) => m.role !== 'system') }
    } finally { sessions.delete(request.id); event.sender.removeListener('destroyed', onDestroyed) }
  })

  // 設定
  ipcMain.handle('settings:get', () => settings.get())
  ipcMain.handle('settings:set', async (_e, patch: Partial<Settings>) => {
    if (patch.tools !== undefined) for (const session of sessions.values()) session.controller.abort()
    const before = settings.get()
    settings.update(patch)
    if (before.modelsDir !== settings.get().modelsDir) library.emit('change')
    await onSettingsChanged()
    // API キーの自動生成などで変わった後の値を返す
    return settings.get()
  })

  // サーバーモード
  ipcMain.handle('lan:status', () => lan.getStatus())
  ipcMain.handle('lan:regenerateKey', async () => {
    settings.update({ lanApiKey: generateApiKey() })
    await onSettingsChanged()
    return settings.get()
  })
  lan.on('status', (s) => send('lan:status', s))
  ipcMain.handle('settings:chooseModelsDir', async () => {
    const win = getWindow()
    const opts = { properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>, defaultPath: settings.get().modelsDir }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths[0]) return null
    settings.update({ modelsDir: r.filePaths[0] })
    library.emit('change')
    return r.filePaths[0]
  })

  // システム情報
  ipcMain.handle('system:info', () => getSystemInfo(runtime, python))
  const stats = new StatsSampler()
  ipcMain.handle('system:stats', () => stats.sample())

  // Hugging Face
  ipcMain.handle('hf:search', (_e, opts: SearchOptions) => hf.search(opts))
  ipcMain.handle('hf:modelInfo', (_e, repoId: string) => hf.modelInfo(repoId))
  ipcMain.handle('hf:files', (_e, repoId: string) => hf.listFiles(repoId))
  ipcMain.handle('hf:quantizedVariants', (_e, repoId: string) => hf.quantizedVariants(repoId))
  ipcMain.handle('hf:remoteHeader', async (_e, repoId: string, filePath: string) => {
    try {
      return await hf.remoteHeader(repoId, filePath)
    } catch {
      return null
    }
  })
  ipcMain.handle('hf:diffusionCheck', async (_e, repoId: string, filePath: string) => {
    try {
      return await hf.diffusionCheck(repoId, filePath)
    } catch {
      return null
    }
  })
  ipcMain.handle('hf:modelConfig', async (_e, repoId: string) => {
    try {
      return await hf.modelConfig(repoId)
    } catch {
      return null
    }
  })

  // ダウンロード
  ipcMain.handle('downloads:start', (_e, repoId: string, entry: ModelEntry, hfMeta: HFGgufMeta | null, mmproj?: ModelEntry | null) =>
    downloads.start(repoId, entry, hfMeta, mmproj ?? null),
  )
  ipcMain.handle('downloads:cancel', (_e, id: string) => downloads.cancel(id))
  ipcMain.handle('downloads:remove', (_e, id: string) => downloads.remove(id))
  ipcMain.handle('downloads:list', () => downloads.list())
  ipcMain.handle('downloads:resume', (_e, id: string) => downloads.resume(id))
  downloads.on('update', (jobs) => send('downloads:update', jobs))
  // 完了だけでなく中断・失敗でもライブラリを更新する (部品の「ダウンロード中」表示が残らないように)
  downloads.on('done', () => library.emit('change'))
  downloads.on('settled', () => library.emit('change'))

  // ライブラリ
  ipcMain.handle('library:list', () => library.list())
  ipcMain.handle('library:remove', async (_e, id: string) => {
    if (server.getStatus().modelId === id) await server.stop()
    // 翻訳用のサーバーが使っているモデルなら先に止める
    if (helper?.getStatus().modelId === id) await helper.stop()
    await library.remove(id)
  })
  ipcMain.handle('library:openFolder', (_e, id: string) => library.openFolder(id))
  library.on('change', () => send('library:change'))

  // ランタイム
  ipcMain.handle('runtime:info', () => runtime.getInfo())
  ipcMain.handle('runtime:backends', () => backendOptions(process.platform, process.arch))
  ipcMain.handle('runtime:install', async (_e, backend: Backend) => {
    // 翻訳用サーバーも同じ llama-server を使っているので両方止める (Windows は実行中の exe を消せない)
    await Promise.all([server.stop(), helper?.stop()])
    const info = await runtime.install(backend)
    settings.update({ backend })
    return info
  })
  ipcMain.handle('runtime:checkUpdate', (_e, backend?: Backend) => runtime.checkUpdate(backend ?? settings.get().backend))
  runtime.on('progress', (p) => send('runtime:progress', p))

  // Python エンジン (Transformers)
  ipcMain.handle('python:info', () => python.getInfo())
  ipcMain.handle('python:install', async (_e, backend: TorchBackend) => {
    if (server.getStatus().engine === 'transformers') await server.stop()
    const info = await python.install(backend)
    settings.update({ torchBackend: backend })
    return info
  })
  ipcMain.handle('python:remove', async () => {
    if (server.getStatus().engine === 'transformers') await server.stop()
    await python.remove()
  })
  python.on('progress', (p) => send('python:progress', p))

  // llama-server
  ipcMain.handle('server:start', async (_e, opts: ServerStartOptions) => {
    const model = await library.get(opts.modelId)
    if (!model) throw new Error(L('モデルが見つかりません。ライブラリを更新してください', 'Model not found. Refresh the library'))
    return server.start(model, opts)
  })
  ipcMain.handle('server:stop', () => server.stop())
  ipcMain.handle('server:status', () => server.getStatus())
  server.on('status', (s) => send('server:status', s))

  // 画像生成エンジン (stable-diffusion.cpp)
  ipcMain.handle('sd:info', () => sd.getInfo())
  ipcMain.handle('sd:backends', () => sdBackendOptions(process.platform, process.arch))
  ipcMain.handle('sd:install', async (_e, backend: SdBackend) => {
    if (server.getStatus().engine === 'sdcpp') await server.stop()
    const info = await sd.install(backend)
    settings.update({ sdBackend: backend })
    return info
  })
  sd.on('progress', (p) => send('sd:progress', p))

  // 画像生成
  ipcMain.handle('video:formats', () => videos.formats())
  ipcMain.handle('video:generate', (_e, params: VideoRequest) => videos.generate(params, progress => send('video:progress', progress)))
  ipcMain.handle('video:cancel', () => videos.cancel())
  ipcMain.handle('video:list', () => videos.list())
  ipcMain.handle('video:openFolder', async () => {
    await mkdir(videos.dir, { recursive: true })
    const error = await shell.openPath(videos.dir)
    if (error) throw new Error(error)
  })
  ipcMain.handle('video:export', async (_e, name: string) => {
    const source = videos.file(name)
    const ext = name.split('.').pop()!
    const dest = await dialog.showSaveDialog({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
    if (!dest.canceled && dest.filePath) await copyFile(source, dest.filePath)
  })

  ipcMain.handle('image:chooseLoras', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'LoRA', extensions: ['safetensors'] }] })
    if (result.canceled) return []
    const items = []
    for (const file of result.filePaths) items.push(await images.addLora(file))
    return items
  })
  ipcMain.handle('image:capabilities', () => images.capabilities())
  ipcMain.handle('image:generate', (_e, params: ImageGenParams, referenceImage?: string | string[]) => images.generate(params, referenceImage))
  ipcMain.handle('image:cancel', () => images.cancel())
  ipcMain.handle('image:status', () => images.getStatus())
  ipcMain.handle('image:reference', (_e, name: string) => images.readReference(name))
  ipcMain.handle('image:list', () => images.list())
  ipcMain.handle('image:remove', (_e, file: string) => images.remove(file))
  ipcMain.handle('image:openFolder', () => images.openFolder())
  images.on('status', (s) => send('image:status', s))

  // 画像生成モデルの部品
  ipcMain.handle('components:status', (_e, family: string) => components.status(family))
  ipcMain.handle('components:download', (_e, family: string, includeVision?: boolean) => components.download(family, includeVision))

  // プロンプト翻訳
  ipcMain.handle('translate:status', () => translation.getStatus())
  ipcMain.handle('translate:setEnabled', (_e, on: boolean) => translation.setEnabled(on))
  ipcMain.handle('translate:chooseFile', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'GGUF', extensions: ['gguf'] }] })
    if (result.canceled || !result.filePaths[0]) return null
    return translation.chooseFile(result.filePaths[0])
  })
  ipcMain.handle('translate:setModel', (_e, id: TranslationModelId) => translation.setModel(id))
  ipcMain.handle('translate:run', (_e, text: string) => translation.translate(text))
  translation.on('status', (s) => send('translate:status', s))

  // 外部リンク
  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) return shell.openExternal(url)
  })
}
