import { ArrowLeft } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import { ModelSettingsPanel } from '../features/model-settings/ModelSettingsPanel.js';

export function ModelSettingsPage() {
  return <section className="model-settings-page">
    <header className="model-settings-page-header">
      <Link to="/projects" className="inline-flex items-center gap-2 text-[11px] text-[#746d64]"><ArrowLeft size={15} /> 返回项目列表</Link>
      <h1 className="border-l border-[#d8d1c6] pl-3 text-[14px] leading-6 font-semibold">AI 模型配置</h1>
    </header>
    <ModelSettingsPanel />
  </section>;
}
