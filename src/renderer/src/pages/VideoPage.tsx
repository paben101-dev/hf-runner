import { useEffect, useState } from 'react'
import { L } from '@shared/i18n'
import { VIDEO_PRESETS, WAN, WAN_REPO, A14B, I14B, I14B_REPO, I14B_DEFAULTS, isA14B, A14B_DEFAULTS, A14B_REPO, isVideoFamily, type VideoClip, type VideoFormat, type VideoProgress, type VideoRequest } from '@shared/video'
import { api, errMsg } from '../api'
import { Section, useApp } from '../App'
import { ImageLoras, useImageLoras } from '../components/ImageLoras'
import { ProgressBar } from '../components/ProgressBar'
import { ComponentsLine, LaunchButton } from './LibraryPage'
import './video.css'

function Frame({ label, value, update }: { label: string; value?: string; update: (value?: string) => void }) {
  const app = useApp()
  return (
    <div className="video-frame">
      {value && <img src={value} alt={label} />}
      <label className="stack">{label}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size >= 12 * 1024 ** 2) {
            app.toast(L('12 MB 未満の画像を選んでください', 'Select a PNG, JPEG or WebP under 12 MB.'), 'error')
            return
          }
          const reader = new FileReader()
          reader.onload = () => update(String(reader.result))
          reader.onerror = () => app.toast(L('画像を読み込めません', 'Could not read image'), 'error')
          reader.readAsDataURL(file)
        }} />
      </label>
      {value && <button type="button" className="ghost small" onClick={() => update()}>{L('解除', 'Remove')}</button>}
    </div>
  )
}

export function VideoPage() {
  const app = useApp()
  const s = app.server
  const ready = s.video && s.state === 'running'
  const i2v = s.videoFamily === I14B
  const activeFamily = s.videoFamily ?? WAN
  const defaults = i2v ? I14B_DEFAULTS : A14B_DEFAULTS
  const dual = isA14B(s.videoFamily)
  const models = app.library.filter(m => isVideoFamily(m.header?.diffusion?.family))
  const [busyId, setBusyId] = useState('')
  const [retry, setRetry] = useState(0)
  const [formats, setFormats] = useState<VideoFormat[]>([])
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<VideoProgress>()
  const [clips, setClips] = useState<VideoClip[]>([])
  const [selected, select] = useState<VideoClip>()
  const [p, setParams] = useState<VideoRequest>({
    ...VIDEO_PRESETS[0], prompt: '', negativePrompt: '', cfg: 5, shift: 5, fps: 16, seed: -1, format: 'webm', loras: [],
  })
  const patch = (values: Partial<VideoRequest>) => setParams(old => ({ ...old, ...values }))
  const loras = useImageLoras(ready ? s.modelId : undefined)
  const highLoras = useImageLoras(ready && dual ? s.modelId : undefined, 'videoHighLoras')
  useEffect(() => {
    setParams(old => ({
      ...VIDEO_PRESETS[0], prompt: old.prompt, negativePrompt: old.negativePrompt, fps: 16, seed: -1,
      format: old.format, loras: [], family: activeFamily, ...(dual ? defaults : { cfg: 5, shift: 5 }),
    }))
  }, [dual, i2v])
  const [refreshing, setRefreshing] = useState(false)
  const refreshGallery = async () => {
    setRefreshing(true)
    try {
      const list = await api.video.list()
      setClips(list)
      select(current => list.find(clip => clip.name === current?.name) ?? list[0])
    } catch (error) {
      report(error)
    } finally {
      setRefreshing(false)
    }
  }
  const report = (err: unknown) => app.toast(errMsg(err), 'error')
  useEffect(() => {
    api.video.list().then(list => {
      setClips(list)
      select(list[0])
    }).catch(e => setError(errMsg(e)))
    return api.video.onProgress(setProgress)
  }, [])
  useEffect(() => {
    setFormats([])
    setError('')
    if (!ready) return
    let live = true
    api.video.formats().then(list => {
      if (!live) return
      setFormats(list)
      patch({ format: list[0] })
    }).catch(e => { if (live) setError(errMsg(e)) })
    return () => { live = false }
  }, [ready, s.port, s.modelId, retry])

  const generate = async () => {
    setError('')
    setProgress({ stage: L('準備中', 'Preparing') })
    try {
      const clip = await api.video.generate({ ...p, loras: loras.items, highLoras: dual ? highLoras.items : undefined })
      if (clip) {
        setClips(old => [clip, ...old])
        select(clip)
      }
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setProgress(undefined)
    }
  }
  const number = (key: 'frames' | 'fps' | 'steps' | 'cfg' | 'shift' | 'seed', label: string, min: number, max: number, step = 1) =>
    <label className="stack small">{label}
      <input required type="number" min={min} max={max} step={step} value={Number.isFinite(p[key]) ? p[key] : ''}
        onChange={e => patch({ [key]: e.target.valueAsNumber })} />
    </label>
  const url = selected && 'hfimg://videos/' + selected.name
  return (
    <div className="page scroll video-page">
      <Section title={L('動画生成', 'Video generation')} right={<span className="tag">{ready ? dual ? (i2v ? 'Wan 2.2 I2V A14B' : 'Wan 2.2 T2V A14B') : 'Wan 2.2 TI2V 5B' : 'Wan 2.2'}</span>}>
        {!ready && <>
          <div className="row gap">
            <button onClick={() => app.openRepo(WAN_REPO)}>Wan 2.2 TI2V 5B ↗</button>
            <span className="muted small">{L('推奨', 'Recommended')} · Q4_K_M GGUF + UMT5-XXL + Wan 2.2 VAE</span>
          </div>
          <div className="row gap">
            <button onClick={() => app.openRepo(I14B_REPO)}>Wan 2.2 I2V A14B ↗</button>
            <button onClick={() => app.openRepo(A14B_REPO)}>Wan 2.2 T2V A14B ↗</button>
            <span className="muted small">{L('テキスト専用', 'Text only')} · Q5_K_M × 2 + UMT5-XXL + Wan 2.1 VAE</span>
          </div>
          {!app.sd?.installed && <a onClick={() => app.setPage('settings')}>{L('設定で stable-diffusion.cpp をインストール', 'Install stable-diffusion.cpp in Settings')}</a>}
          {models.map(m => <div className="stack" key={m.id}>
            <div className="row gap">{m.displayName}
              <LaunchButton model={m} busy={busyId === m.id} disabled={!app.sd?.installed || !!busyId} onLaunch={async () => {
                setBusyId(m.id)
                try { await api.server.start({ modelId: m.id }) } catch (e) { report(e) } finally { setBusyId('') }
              }} />
            </div>
            <ComponentsLine model={m} />
          </div>)}
          {s.video && s.state === 'starting' && <ProgressBar value={s.progress?.fraction} max={1} />}
          {s.video && s.error && <div className="err">{s.error}</div>}
        </>}
        {ready && <form className="stack" onSubmit={e => { e.preventDefault(); if (!progress && formats.length) void generate() }}>
          <div className="muted small">{s.modelName} · Euler · {p.width} × {p.height} · {(p.frames / p.fps || 0).toFixed(2)} s</div>
          <fieldset className="video-fields" disabled={!!progress}>
            <label className="stack">{L('プロンプト', 'Prompt')}
              <textarea rows={3} required value={p.prompt} placeholder={L('被写体、動き、カメラを記述', 'Describe the subject, motion and camera movement')} onChange={e => patch({ prompt: e.target.value })} />
            </label>
            <label className="stack">{L('ネガティブプロンプト', 'Negative prompt')}
              <textarea rows={2} value={p.negativePrompt} onChange={e => patch({ negativePrompt: e.target.value })} />
            </label>
            {i2v && <Frame label={L('開始画像（必須）', 'Start frame (required)')} value={p.start} update={start => patch({ start, end: undefined })} />}
            {dual ? <div className="video-experts">
              <div className="video-values">
                <label className="stack small">{L('ステップ配分', 'Expert split')}
                  <select value={p.highSteps === -1 ? 'auto' : 'manual'} onChange={e => patch({ highSteps: e.target.value === 'auto' ? -1 : Math.max(1, Math.floor(p.steps / 2)) })}>
                    <option value="auto">{L('自動', 'Automatic')}</option>
                    <option value="manual" disabled={p.steps < 2}>{L('手動', 'Manual')}</option>
                  </select>
                </label>
                {p.highSteps === -1 ? <label className="stack small">{L('切替境界', 'Noise boundary')}
                  <input type="number" required min={0.001} max={0.999} step={0.001} value={p.boundary ?? ''} onChange={e => patch({ boundary: e.target.value ? Number(e.target.value) : undefined })} />
                </label> : <label className="stack small">{L('高ノイズステップ', 'High-noise steps')}
                  <input type="number" required min={1} max={p.steps - 1} value={p.highSteps ?? ''} onChange={e => patch({ highSteps: e.target.value ? Number(e.target.value) : undefined })} />
                </label>}
              </div>
              <span className="small muted">{p.highSteps === -1
                ? L('ノイズ境界で自動的に切り替えます。', 'The noise boundary determines when sampling switches experts.')
                : L('低ノイズステップ', 'Low-noise steps') + ' · ' + Math.max(0, p.steps - (p.highSteps ?? 0))}</span>
            </div> : <div className="video-grid">
              <Frame label={L('開始画像（任意）', 'Start frame (optional)')} value={p.start} update={start => patch(start ? { start } : { start, end: undefined })} />
              {p.start && <Frame label={L('終了画像（任意）', 'End frame (optional)')} value={p.end} update={end => patch({ end })} />}
            </div>}
            <div className="video-grid">
              {VIDEO_PRESETS.map((preset, i) => <button key={preset.width} type="button" aria-pressed={p.width === preset.width}
                onClick={() => patch({ ...preset, fps: 16, ...(dual ? defaults : {}) })}>
                {[L('プレビュー', 'Preview'), L('標準', 'Balanced'), L('高品質（試験的）', 'Quality (experimental)')][i]}
                <div className="small muted">{preset.width} × {preset.height} · {preset.frames}f</div>
              </button>)}
            </div>
            <div className="video-values">
              {number('frames', L('フレーム数', 'Frames'), 1, 81, 4)}
              {number('fps', 'FPS', 1, 60)}
              {number('steps', dual ? L('合計ステップ', 'Total steps') : L('ステップ', 'Steps'), dual ? 2 : 1, 100)}
              {number('cfg', 'CFG', 0, 30, 0.1)}
              {number('shift', 'Flow shift', 0, 30, 0.1)}
              {number('seed', L('シード (-1 自動)', 'Seed (-1 random)'), -1, 2147483647)}
              <label className="stack small">{L('形式', 'Format')}
                <select value={p.format} onChange={e => patch({ format: e.target.value as VideoFormat })}>
                  {formats.map(f => <option value={f} key={f}>{f.toUpperCase()}</option>)}
                </select>
              </label>
            </div>
            {formats.length > 0 && !formats.includes('mp4') && <span className="small muted">{L('MP4 には FFmpeg 対応の sd-server が必要です', 'MP4 requires an FFmpeg-enabled sd-server.')}</span>}
            {dual && <ImageLoras {...highLoras} label={L('高ノイズ LoRA', 'High-noise LoRA')} family="wan" disabled={!!progress} />}
            <ImageLoras label={dual ? L('低ノイズ LoRA', 'Low-noise LoRA') : undefined} {...loras} family="wan" disabled={!!progress} />
          </fieldset>
          {!progress && <button className="primary" disabled={!p.prompt.trim() || !formats.length}>{L('動画を生成', 'Generate video')}</button>}
        </form>}
        {progress && <div className="stack" role="status">
          <div className="row gap">{progress.stage} {progress.total ? `${progress.completed ?? 0} / ${progress.total}` : ''}
            <button onClick={() => api.video.cancel().catch(report)}>{L('中止', 'Cancel')}</button>
          </div>
          <ProgressBar value={progress.completed ?? undefined} max={progress.total ?? undefined} />
        </div>}
        {error && <div className="err pre" role="alert">{error}</div>}
        {ready && error && !formats.length && <button onClick={() => setRetry(n => n + 1)}>{L('再試行', 'Retry connection')}</button>}
      </Section>
      <Section title={L('動画ギャラリー', 'Video gallery')} right={<div className="row gap">
        <button disabled={refreshing} onClick={refreshGallery}>{L('更新', 'Refresh')}</button>
        <button onClick={() => api.video.openFolder().catch(report)}>{L('フォルダーを開く', 'Open folder')}</button>
      </div>}>
        {!selected ? <span className="muted">{L('生成した動画がここに表示されます', 'Your generated clips will appear here.')}</span> : <>
          <select aria-label={L('動画', 'Clip')} value={selected.name} onChange={e => select(clips.find(c => c.name === e.target.value))}>
            {clips.map(c => <option value={c.name} key={c.name}>{new Date(Number(c.name.slice(0, 13))).toLocaleString()} · {c.params.family === I14B ? 'I2V A14B' : c.params.family === A14B ? 'T2V A14B' : '5B'} · {c.params.prompt.slice(0, 70)}</option>)}
          </select>
          {selected.params.format === 'webp' ? <img className="video-player" src={url} alt={selected.params.prompt} /> :
            <video className="video-player" src={url} controls loop playsInline
              onError={() => report(L('再生できません。保存した動画を外部プレーヤーで開いてください。', 'Playback failed. Open the saved clip in an external player.'))} />}
          <div className="row gap">
            <button onClick={() => api.video.export(selected.name).catch(report)}>{L('保存', 'Export')} {selected.params.format.toUpperCase()}</button>
            {ready && (selected.params.family ?? WAN) === (activeFamily) && <button disabled={!!progress || !formats.length} onClick={() => {
              setParams({ ...selected.params, format: formats.includes(selected.params.format) ? selected.params.format : formats[0] })
              loras.update(selected.params.loras)
              if (dual) highLoras.update(selected.params.highLoras ?? [])
            }}>{L('設定を再利用', 'Reuse settings')}</button>}
            <span className="muted small">Seed {selected.params.seed} · {selected.params.frames}f · {selected.params.fps} FPS</span>
          </div>
          {selected.inputs > 0 && <span className="muted small">{L('入力画像は再選択してください', 'Reattach reference images to repeat this clip.')}</span>}
        </>}
      </Section>
    </div>
  )
}
