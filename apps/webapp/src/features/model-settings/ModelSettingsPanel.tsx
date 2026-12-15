import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, PencilSimple, Plus, SpinnerGap, Trash } from '@phosphor-icons/react';
import { createAiProviderSchema, saveAiModelSchema, saveModelConfigSchema, updateAiProviderSchema, type AiModel, type AiProvider, type ModelConfig } from '@xhm-design/contracts';
import { ZodError } from 'zod';
import { createAiProvider, getModelSettings, modelSettingsQueryKey, removeModelSetting, saveAiModel, saveModelConfig, updateAiProvider } from './api.js';
import { ModelAuditPanel } from './ModelAuditPanel.js';

type Section = 'configs' | 'providers' | 'models';
const sections: { key: Section; label: string }[] = [
  { key: 'configs', label: '模型组合' }, { key: 'providers', label: '服务商' }, { key: 'models', label: '模型枚举' },
];
const emptyForm = { id: '', name: '', host: '', apiKey: '', modelId: '', providerId: '', modelCatalogId: '' };

export function ModelSettingsPanel({ onUse }: { onUse?: (config: ModelConfig) => Promise<void> }) {
  const [area, setArea] = useState<'settings' | 'audit'>('settings');
  return <div className="model-settings-panel" data-area={area}>
    <nav className="model-settings-navigation flex shrink-0 gap-1 border-b border-[#d8d1c6] pb-[5px]" aria-label="AI 模型管理">
      <button className={`audit-area-button ${area === 'settings' ? 'audit-area-active' : ''}`} type="button" aria-pressed={area === 'settings'} onClick={() => setArea('settings')}>配置管理</button>
      <button className={`audit-area-button ${area === 'audit' ? 'audit-area-active' : ''}`} type="button" aria-pressed={area === 'audit'} onClick={() => setArea('audit')}>调用日志与用量</button>
    </nav>
    <div className="model-settings-content" hidden={area !== 'settings'}><ModelConfigurationPanel onUse={onUse} /></div>
    {area === 'audit' && <ModelAuditPanel />}
  </div>;
}

function ModelConfigurationPanel({ onUse }: { onUse?: (config: ModelConfig) => Promise<void> }) {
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
    <div className="model-settings flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 border-b border-[#ddd7cd]">
        <div className="flex gap-1" aria-label="模型配置分类">
          {sections.map(item => (
            <button className={`settings-tab ${section === item.key ? 'settings-tab-active' : ''}`} key={item.key} type="button" aria-pressed={section === item.key} disabled={mutation.isPending} onClick={() => switchSection(item.key)}>
              {item.label}<span className="ml-2 font-mono tabular-nums text-[#91887d]">{settings.data?.[item.key].length ?? '—'}</span>
            </button>
          ))}
        </div>
        <p className="py-1.5 text-[11px] text-[#847b70]">添加服务商与模型，保存常用组合，在设计面板直接切换。</p>
      </div>
      {settings.isPending && <div className="model-configuration-layout" role="status">
        <span className="sr-only">正在加载模型配置…</span>
        <div className="space-y-4 p-3" aria-hidden="true"><div className="skeleton h-3 w-24" />{[0, 1, 2].map(row => <div key={row} className="skeleton h-7 rounded-[3px]" />)}</div>
        <div className="divide-y divide-[#e5dfd5]" aria-hidden="true">{[0, 1, 2].map(row => <div key={row} className="grid grid-cols-3 gap-4 p-3">{[0, 1, 2].map(column => <div key={column} className="skeleton h-3 rounded-[2px]" />)}</div>)}</div>
      </div>}
      {settings.isError && <div role="alert" className="settings-error my-2">{settings.error.message}<button className="ml-3 underline" onClick={() => void settings.refetch()} type="button">重试</button></div>}
      {settings.data && (
        <>
          {error && <p className="settings-error my-2 shrink-0" role="alert">{error}</p>}
          {notice && <p className="flex shrink-0 items-center gap-1.5 border-b border-[#ddd7cd] px-2 py-1.5 text-[11px] text-[#54715f]" role="status"><Check size={13} />{notice}</p>}
          <div className="model-configuration-layout">
            <form onSubmit={event => void submit(event)} className="model-configuration-form min-w-0 bg-[#f5f2ec] p-3">
              <h2 className="mb-2 text-[12px] font-semibold">{form.id ? '编辑' : '添加'}{sections.find(item => item.key === section)?.label}</h2>
              <fieldset className="space-y-2.5" disabled={mutation.isPending}>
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
                <div className="flex items-center gap-2 pt-1">
                  <button className="settings-primary" type="submit" disabled={section === 'configs' && !canCreateConfig}>
                    {mutation.isPending ? <SpinnerGap className="animate-spin" size={15} /> : <Plus size={15} />}{mutation.isPending ? '保存中…' : form.id ? '保存修改' : section === 'configs' ? '保存组合' : '添加'}
                  </button>
                  {form.id && <button type="button" className="text-[11px] text-[#746d64] underline" onClick={reset}>取消编辑</button>}
                </div>
              </fieldset>
            </form>
            <div key={section} className="model-configuration-results min-w-0 overflow-auto bg-[#faf9f5]" role="region" aria-label={`${sections.find(item => item.key === section)?.label}列表`} tabIndex={0}>
              {settings.data[section].length === 0 && <div className="grid min-h-40 place-content-center p-5 text-center">
                <p className="text-[12px] font-medium">还没有{sections.find(item => item.key === section)?.label}</p>
                <p className="mt-1 text-[11px] leading-5 text-[#847b70]">{section === 'configs' ? '保存组合后会显示在这里，并同步到设计面板的下拉框。' : '填写信息并保存后，即可用于模型组合。'}</p>
              </div>}
              {settings.data[section].length > 0 && <table className="model-configuration-table" data-section={section}>
                <caption className="sr-only">{sections.find(item => item.key === section)?.label}列表</caption>
                <thead><tr><th scope="col">名称</th>{section === 'configs' && <th scope="col">服务商 / 模型</th>}{section === 'models' && <th scope="col">Model / 模型标识</th>}{section !== 'models' && <><th scope="col">Host</th><th scope="col">APIKey</th></>}<th scope="col" className="text-right">操作</th></tr></thead>
                <tbody>
                {settings.data[section].map(item => {
                  const config = section === 'configs' ? item as ModelConfig : undefined;
                  const provider = config ? settings.data.providers.find(value => value.id === config.providerId) : section === 'providers' ? item as AiProvider : undefined;
                  const model = config ? settings.data.models.find(value => value.id === config.modelCatalogId) : section === 'models' ? item as AiModel : undefined;
                  return <tr key={item.id} className={form.id === item.id ? 'bg-[#eee2dd]' : undefined}>
                    <td><span className="block max-w-48 truncate font-medium" title={item.name}>{item.name}</span>{form.id === item.id && <span className="text-[10px] text-[#8f4038]">编辑中</span>}</td>
                    {config && <td><p className="max-w-48 truncate text-[#746d64]" title={`${provider?.name} / ${model?.name}`}>{provider?.name} / {model?.name}</p><p className="max-w-48 truncate font-mono text-[#625b52]" title={model?.modelId}>{model?.modelId}</p></td>}
                    {section === 'models' && <td className="break-all font-mono text-[#625b52]">{model?.modelId}</td>}
                    {section !== 'models' && <><td><span className="block max-w-72 truncate font-mono text-[#847b70]" title={provider?.host}>{provider?.host}</span></td><td><span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-[#54715f]"><Check size={12} />已配置</span></td></>}
                    <td><div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        {config && onUse && <button className="audit-button mr-1" type="button" disabled={mutation.isPending} onClick={() => mutation.mutate(() => onUse(config))}>使用此组合</button>}
                        <button className="icon-button" type="button" aria-label={`编辑 ${item.name}`} disabled={mutation.isPending} onClick={() => edit(item)}><PencilSimple size={15} /></button>
                        <button className="icon-button" type="button" aria-label={`删除 ${item.name}`} disabled={mutation.isPending} onClick={() => void remove(item.id, item.name)}><Trash size={15} /></button>
                    </div></td>
                  </tr>;
                })}
                </tbody>
              </table>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
