import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { App } from './app/App.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { ProjectListPage } from './pages/ProjectListPage.js';
import { ProjectWorkbenchPage } from './pages/ProjectWorkbenchPage.js';
import { ModelSettingsPage } from './pages/ModelSettingsPage.js';
import './styles/app.css';

const baseUrl = import.meta.env.BASE_URL;
const basename = baseUrl === '/' ? '/' : baseUrl.slice(0, -1);
const router = createBrowserRouter([
  {
    element: <App />,
    children: [
      { index: true, element: <Navigate replace to="/projects" /> },
      { path: 'projects', element: <ProjectListPage /> },
      { path: 'projects/:projectId', element: <ProjectWorkbenchPage /> },
      { path: 'settings/models', element: <ModelSettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
], { basename });

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
