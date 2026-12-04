import { ArrowLeft } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import { ModelSettingsPanel } from '../features/model-settings/ModelSettingsPanel.js';

export function ModelSettingsPage() {
  return <section className="mx-auto max-w-[1100px] px-5 py-8 md:px-8">
    <Link to="/projects" className="mb-6 inline-flex items-center gap-2 text-[12px] text-[#746d64]"><ArrowLeft size={15} /> 返回项目列表</Link>
    <h1 className="mb-3 text-[26px] font-semibold tracking-[-0.03em]">AI 模型配置</h1>
    <ModelSettingsPanel />
  </section>;
}
