import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, PencilSimple, Plus, SpinnerGap, Trash } from '@phosphor-icons/react';
import { createAiProviderSchema, saveAiModelSchema, saveModelConfigSchema, updateAiProviderSchema, type AiModel, type AiProvider, type ModelConfig } from '@xhm-design/contracts';
import { ZodError } from 'zod';
import { createAiProvider, getModelSettings, modelSettingsQueryKey, removeModelSetting, saveAiModel, saveModelConfig, updateAiProvider } from './api.js';

type Section = 'configs' | 'providers' | 'models';
const sections: { key: Section; label: string }[] = [
  { key: 'configs', label: '模型组合' }, { key: 'providers', label: '服务商' }, { key: 'models', label: '模型枚举' },
];
const emptyForm = { id: '', name: '', host: '', apiKey: '', modelId: '', providerId: '', modelCatalogId: '' };

export function ModelSettingsPanel({ onUse }: { onUse?: (config: ModelConfig) => Promise<void> }) {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<Section>('configs');
  const [form, setForm] = useState(emptyForm);
  const [notice, setNotice] = useState('');
  const settings = useQuery({ queryKey: modelSettingsQueryKey, queryFn: ({ signal }) => getModelSettings(signal) });
  const mutation = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: modelSettingsQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['model-selection'] }),
      ]);
    },
  });
  function reset() { setForm(emptyForm); mutation.reset(); }
  function switchSection(next: Section) { setSection(next); reset(); setNotice(''); }
  function edit(item: AiProvider | AiModel | ModelConfig) {
    setForm({ ...emptyForm, ...item }); mutation.reset(); setNotice('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setNotice('');
    try {
      await mutation.mutateAsync(async () => {
        if (section === 'providers') {
          const input = { name: form.name, host: form.host, ...(form.apiKey.trim() ? { apiKey: form.apiKey } : {}) };
          return form.id ? updateAiProvider(form.id, updateAiProviderSchema.parse(input)) : createAiProvider(createAiProviderSchema.parse(input));
        }
        if (section === 'models') return saveAiModel(form.id || undefined, saveAiModelSchema.parse({ name: form.name, modelId: form.modelId }));
        return saveModelConfig(form.id || undefined, saveModelConfigSchema.parse({
          name: form.name,
          providerId: form.providerId || settings.data?.providers[0]?.id,
          modelCatalogId: form.modelCatalogId || settings.data?.models[0]?.id,
        }));
      });
      setForm(emptyForm);
      setNotice(section === 'configs' ? '组合已保存，可在设计面板下拉选择。' : '已保存。');
    } catch { /* The form retains input and renders the mutation error. */ }
  }
  async function remove(id: string, name: string) {
    if (!window.confirm(`删除“${name}”？${section === 'configs' ? '使用此组合的项目将清除该选择。' : ''}`)) return;
    setNotice('');
    try {
      await mutation.mutateAsync(() => removeModelSetting(section, id));
      if (form.id === id) setForm(emptyForm);
      setNotice('已删除。');
    } catch { /* Shown below. */ }
  }
  const error = mutation.error instanceof ZodError ? mutation.error.issues[0]?.message : mutation.error?.message;
  const canCreateConfig = Boolean(settings.data?.providers.length && settings.data.models.length);

  return (
    <div className="model-settings">
      <p className="mb-5 text-[13px] leading-6 text-[#746d64]">添加服务商与模型，保存常用组合，在设计面板直接切换。</p>
      <div className="mb-5 flex gap-1 border-b border-[#ddd7cd]" aria-label="模型配置分类">
        {sections.map(item => (
          <button className={`settings-tab ${section === item.key ? 'settings-tab-active' : ''}`} key={item.key} type="button" aria-pressed={section === item.key} disabled={mutation.isPending} onClick={() => switchSection(item.key)}>
            {item.label}<span className="ml-2 text-[#91887d]">{settings.data?.[item.key].length ?? '—'}</span>
          </button>
        ))}
      </div>
      {settings.isPending && <p className="flex items-center gap-2 py-10 text-[#746d64]" role="status"><SpinnerGap className="animate-spin" size={16} /> 正在加载模型配置…</p>}
      {settings.isError && <div role="alert" className="settings-error">{settings.error.message}<button className="ml-3 underline" onClick={() => void settings.refetch()} type="button">重试</button></div>}
      {settings.data && (
        <>
          {error && <p className="settings-error mb-4" role="alert">{error}</p>}
          {notice && <p className="mb-4 flex items-center gap-2 text-[13px] text-[#54715f]" role="status"><Check size={16} />{notice}</p>}
          <div className="grid items-start gap-6 md:grid-cols-[280px_minmax(0,1fr)]">
            <form onSubmit={event => void submit(event)} className="rounded-[4px] border border-[#d8d1c6] bg-[#f5f2ec] p-4">
              <h2 className="mb-4 text-[14px] font-semibold">{form.id ? '编辑' : '添加'}{sections.find(item => item.key === section)?.label}</h2>
              <fieldset className="space-y-4" disabled={mutation.isPending}>
                <label className="settings-field">{section === 'providers' ? '服务商名称' : section === 'models' ? '模型显示名称' : '组合名称'}
                  <input className="settings-input" value={form.name} maxLength={120} required onChange={event => setForm({ ...form, name: event.target.value })} placeholder={section === 'configs' ? '例如：日常页面设计' : section === 'providers' ? '例如：我的模型服务' : '例如：主力设计模型'} />
                </label>
                {section === 'providers' && <>
                  <label className="settings-field">服务商 Host
                    <input className="settings-input font-mono" type="url" value={form.host} maxLength={500} required onChange={event => setForm({ ...form, host: event.target.value })} placeholder="https://api.example.com/v1" />
                  </label>
                  <label className="settings-field">APIKey
                    <input className="settings-input font-mono" type="password" autoComplete="new-password" spellCheck={false} value={form.apiKey} maxLength={4096} required={!form.id} onChange={event => setForm({ ...form, apiKey: event.target.value })} placeholder={form.id ? '留空保留已保存的密钥' : '填写该 Host 对应的 APIKey'} />
                  </label>
                  <p className="settings-help">每个 Host 对应一份密钥。修改 Host 时需重新填写 APIKey；密钥加密保存，不在列表中回显。</p>
                  <p className="settings-help">当前支持 Responses 兼容服务。填写 API 基础地址（通常以 /v1 结尾），无需附加 /responses。执行设计时会将相关项目内容发送到此服务商。</p>
                </>}
                {section === 'models' && <>
                  <label className="settings-field">Model / 模型标识
                    <input className="settings-input font-mono" value={form.modelId} maxLength={160} required onChange={event => setForm({ ...form, modelId: event.target.value })} placeholder="服务商提供的模型 ID" />
                  </label>
                  <p className="settings-help">请求时使用此标识。请填写服务商实际支持的模型名称，同一个模型可用于多个服务商组合。</p>
                </>}
                {section === 'configs' && <>
                  <label className="settings-field">服务商
                    <select className="settings-input" value={form.providerId || settings.data.providers[0]?.id || ''} required onChange={event => setForm({ ...form, providerId: event.target.value })}>
                      {!settings.data.providers.length && <option value="">请先添加服务商</option>}
                      {settings.data.providers.map(item => <option value={item.id} key={item.id}>{item.name} · {item.host}</option>)}
                    </select>
                  </label>
                  <label className="settings-field">模型
                    <select className="settings-input" value={form.modelCatalogId || settings.data.models[0]?.id || ''} required onChange={event => setForm({ ...form, modelCatalogId: event.target.value })}>
                      {!settings.data.models.length && <option value="">请先添加模型枚举</option>}
                      {settings.data.models.map(item => <option value={item.id} key={item.id}>{item.name} · {item.modelId}</option>)}
                    </select>
                  </label>
                  <p className="settings-help">组合复用服务商的 Host 与 APIKey，修改服务商配置后，新的设计任务自动使用最新配置。</p>
                  {!canCreateConfig && <p className="settings-help">先在上方“服务商”和“模型枚举”中各添加一项，即可创建组合。</p>}
                </>}
                <div className="flex items-center gap-3 pt-1">
                  <button className="settings-primary" type="submit" disabled={section === 'configs' && !canCreateConfig}>
                    {mutation.isPending ? <SpinnerGap className="animate-spin" size={15} /> : <Plus size={15} />}{mutation.isPending ? '保存中…' : form.id ? '保存修改' : section === 'configs' ? '保存组合' : '添加'}
                  </button>
                  {form.id && <button type="button" className="text-[12px] text-[#746d64] underline" onClick={reset}>取消编辑</button>}
                </div>
              </fieldset>
            </form>
            <div className="min-w-0">
              {settings.data[section].length === 0 && <div className="rounded-[4px] border border-dashed border-[#ccc4b9] p-8 text-center">
                <p className="text-[14px] font-medium">还没有{sections.find(item => item.key === section)?.label}</p>
                <p className="mt-2 text-[12px] leading-6 text-[#847b70]">{section === 'configs' ? '创建后会在这里显示组合卡片，并同步到设计面板的下拉框。' : '在左侧填写信息，保存后即可用于模型组合。'}</p>
              </div>}
              <div className="grid gap-3">
                {settings.data[section].map(item => {
                  const config = section === 'configs' ? item as ModelConfig : undefined;
                  const provider = config ? settings.data.providers.find(value => value.id === config.providerId) : section === 'providers' ? item as AiProvider : undefined;
                  const model = config ? settings.data.models.find(value => value.id === config.modelCatalogId) : section === 'models' ? item as AiModel : undefined;
                  return <article key={item.id} className={`rounded-[4px] border bg-white p-4 ${form.id === item.id ? 'border-[#a4493f]' : 'border-[#d8d1c6]'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="min-w-0 break-words text-[14px] font-semibold">{item.name}</h3>
                      <div className="flex shrink-0 gap-1">
                        <button className="icon-button" type="button" aria-label={`编辑 ${item.name}`} disabled={mutation.isPending} onClick={() => edit(item)}><PencilSimple size={15} /></button>
                        <button className="icon-button" type="button" aria-label={`删除 ${item.name}`} disabled={mutation.isPending} onClick={() => void remove(item.id, item.name)}><Trash size={15} /></button>
                      </div>
                    </div>
                    {config && <p className="mt-2 text-[12px] text-[#746d64]">{provider?.name} / {model?.name}</p>}
                    {model && <p className="mt-2 break-all font-mono text-[12px] text-[#625b52]">{model.modelId}</p>}
                    {provider && <p className="mt-2 break-all font-mono text-[12px] text-[#847b70]">{provider.host}</p>}
                    {provider && <p className="mt-3 flex items-center gap-1 text-[11px] text-[#54715f]"><Check size={13} /> APIKey 已配置</p>}
                    {config && onUse && <button className="toolbar-button mt-4" type="button" disabled={mutation.isPending} onClick={() => mutation.mutate(() => onUse(config))}>使用此组合</button>}
                  </article>;
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
