import { ArrowLeft } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section className="mx-auto grid min-h-[calc(100dvh-3.5rem)] max-w-5xl content-center px-6 py-16">
      <p className="mb-3 font-mono text-xs tracking-[0.16em] text-[#a4493f]">404 / NOT FOUND</p>
      <h1 className="max-w-xl text-4xl font-semibold tracking-[-0.05em] md:text-6xl">这个页面不在当前项目里。</h1>
      <Link className="mt-8 inline-flex w-fit items-center gap-2 border-b border-[#2b2925] pb-1 text-sm font-medium" to="/projects">
        <ArrowLeft size={16} /> 返回项目列表
      </Link>
    </section>
  );
}
