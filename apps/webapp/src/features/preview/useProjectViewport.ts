import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { defaultViewportOrder, type ProjectDetail, type ViewportMode, type ViewportOrder } from '@xhm-design/contracts';
import { saveProjectLayout } from '../projects/api.js';

// The workbench is keyed by project ID so temporary preview choices never leak into another project.
export function useProjectViewport(projectId: string, project: ProjectDetail | undefined) {
  const queryClient = useQueryClient();
  const [selectedViewport, setSelectedViewport] = useState<ViewportMode>();
  const save = useMutation({
    mutationFn: (viewportOrder: ViewportOrder) => saveProjectLayout(projectId, { viewportOrder }),
    onMutate: () => queryClient.cancelQueries({ queryKey: ['project', projectId] }),
    onSuccess: async result => {
      setSelectedViewport(result.viewportOrder[0]);
      // Patch only the preference; a simultaneous file save may have advanced the revision.
      queryClient.setQueryData<ProjectDetail>(['project', projectId], current => current ? { ...current, ...result } : current);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
      ]);
    },
  });
  const order: ViewportOrder = (save.isPending ? save.variables : undefined)
    ?? project?.viewportOrder ?? [...defaultViewportOrder];
  return {
    order,
    viewport: save.isPending ? order[0] : selectedViewport ?? order[0],
    select: setSelectedViewport,
    reorder: (next: ViewportOrder) => {
      if (!save.isPending && next.some((mode, index) => mode !== order[index])) save.mutate(next);
    },
    isSaving: save.isPending,
    error: save.error,
    retry: () => { if (!save.isPending && save.variables) save.mutate(save.variables); },
  };
}
