import { useState } from 'react'
import type { ImageLora } from '@shared/types'
import { L } from '@shared/i18n'
import { api, errMsg } from '../api'
import { useApp } from '../App'

export function useImageLoras(modelId?: string, storageKey = 'imageLoras') {
  const [stacks, setStacks] = useState<Record<string, ImageLora[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {}
    } catch {
      return {}
    }
  })
  const items = modelId && Array.isArray(stacks[modelId]) ? stacks[modelId] : []
  const update = (next: ImageLora[]) => {
    if (!modelId) return
    const saved = { ...stacks, [modelId]: next }
    localStorage.setItem(storageKey, JSON.stringify(saved))
    setStacks(saved)
  }
  return { items, update }
}

interface Props {
  label?: string
  items: ImageLora[]
  update: (items: ImageLora[]) => void
  family: string
  disabled: boolean
}

export function ImageLoras({ label, items, update, family, disabled }: Props) {
  const app = useApp()
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setBusy(true)
    try {
      const incoming = await api.image.chooseLoras()
      if (!incoming.length) return
      const merged = new Map(items.map(item => [item.path, item]))
      for (const item of incoming) if (!merged.has(item.path)) merged.set(item.path, item)
      update([...merged.values()])
    } catch (e) {
      app.toast(errMsg(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const change = (item: ImageLora, patch: Partial<ImageLora>) =>
    update(items.map(entry => entry === item ? { ...entry, ...patch } : entry))

  return (
    <fieldset className="image-loras stack" disabled={disabled || busy}>
      <legend>{label ?? 'LoRA'} {items.length > 0 && `(${items.filter(x => x.enabled && x.strength !== 0).length}/${items.length})`}</legend>
      {items.map(item => (
        <div key={item.path}>
          <div className="row gap">
            <label className="check lora-name" title={item.name}>
              <input type="checkbox" checked={item.enabled} onChange={e => change(item, { enabled: e.target.checked })} />
              <span>{item.name}</span>
            </label>
            <label className="inline">
              {L('強度', 'Strength')}
              <input type="range" min="-2" max="2" step="0.05" value={item.strength} disabled={!item.enabled}
                onChange={e => change(item, { strength: Number(e.target.value) })} />
              <output>{item.strength.toFixed(2)}</output>
            </label>
            <button type="button" className="ghost small" onClick={() => update(items.filter(x => x !== item))}>{L('解除', 'Remove')}</button>
          </div>
          {item.enabled && (!item.family || item.family !== family) && (
            <div className="small warn-text">
              {item.family && family !== 'unet' && family !== 'dit'
                ? L(`系統が異なります: ${item.family} / ${family}`, `Possible mismatch. Adapter targets ${item.family}, current model is ${family}.`)
                : L('互換性不明。ベースモデルを確認してください。', 'Compatibility unknown. Check the adapter’s base model.')}
            </div>
          )}
        </div>
      ))}
      <div className="row gap">
        <button type="button" className="ghost small" onClick={add}>{busy ? L('追加中…', 'Importing…') : L('＋ LoRA を追加', '+ Add LoRA')}</button>
        {!!items.length && <button type="button" className="ghost small" onClick={() => update([])}>{L('すべて解除', 'Clear all')}</button>}
        <span className="small muted">{L('選択したファイルはアプリ内にコピーされ、解除後も残ります。', 'Imports a copy of each .safetensors file. Removing it here keeps the copy.')}</span>
      </div>
    </fieldset>
  )
}
