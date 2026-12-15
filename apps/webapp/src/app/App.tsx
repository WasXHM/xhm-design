import { CodeBlock, DotOutline, SlidersHorizontal } from '@phosphor-icons/react';
import { Link, Outlet, useLocation } from 'react-router-dom';

export function App() {
  const location = useLocation();
  const isWorkbench = /^\/projects\/[^/]+\/?$/.test(location.pathname);

  return (
    <div className="app-shell min-h-[100dvh] bg-[#f6f4ef] text-[#2b2925]">
      <header className={`flex items-center justify-between border-b border-[#dcd7cc] bg-[#faf9f5] ${isWorkbench ? 'h-10 px-3.5' : 'h-14 px-5 md:px-7'}`}>
        <Link className="group flex items-center gap-2.5 text-sm font-semibold tracking-[-0.02em]" to="/projects">
          <span className={`grid place-items-center rounded-[3px] bg-[#a4493f] text-white transition-transform duration-300 group-hover:-rotate-3 ${isWorkbench ? 'size-6' : 'size-7'}`}>
            <CodeBlock size={isWorkbench ? 15 : 17} weight="bold" />
          </span>
          <span>XHM_Design</span>
          <span className={`font-normal text-[#817a70] ${isWorkbench ? 'hidden' : 'hidden sm:inline'}`}>小红帽设计工作室</span>
        </Link>
        <div className="flex items-center gap-1.5 text-xs text-[#736d64]">
          <Link className="mr-3 inline-flex items-center gap-1.5 hover:text-[#a4493f]" to="/settings/models"><SlidersHorizontal size={15} /> AI 模型配置</Link>
          <DotOutline className="text-[#4d765f]" size={20} weight="fill" />
          本地工作台
        </div>
      </header>
      <main id="main-content">
        <Outlet />
      </main>
    </div>
  );
}
