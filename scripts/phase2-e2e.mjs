const webOrigin = process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173';
let projectId;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function jsonRequest(path, init) {
  const response = await fetch(`${webOrigin}${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function expectOk(path, init) {
  const result = await jsonRequest(path, init);
  assert(result.response.ok, `${init?.method ?? 'GET'} ${path} failed: ${result.response.status} ${JSON.stringify(result.body)}`);
  return result;
}

async function createTask(baseRevisionId, instruction, scope = { type: 'PAGE', targetPath: 'index.html' }) {
  const result = await expectOk(`/api/v1/projects/${projectId}/design-tasks`, {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ baseRevisionId, instruction, scope }),
  });
  assert(result.response.status === 202, 'Design task creation did not return 202.');
  return result.body;
}

async function collectEvents(taskId, lastEventId) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${webOrigin}/api/v1/design-tasks/${taskId}/events`, {
      headers: lastEventId === undefined ? undefined : { 'Last-Event-ID': String(lastEventId) },
      signal: controller.signal,
    });
    assert(response.ok && response.body, `SSE connection failed with ${response.status}.`);
    assert(response.headers.get('content-type')?.includes('text/event-stream'), 'Task events did not use text/event-stream.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const events = [];
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }).replaceAll('\r\n', '\n');
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        if (!frame || frame.startsWith(':') || frame.startsWith('retry:')) continue;
        const event = { id: undefined, type: 'message', data: undefined };
        for (const line of frame.split('\n')) {
          if (line.startsWith('id:')) event.id = Number(line.slice(3).trim());
          if (line.startsWith('event:')) event.type = line.slice(6).trim();
          if (line.startsWith('data:')) event.data = JSON.parse(line.slice(5).trim());
        }
        if (event.data) events.push(event);
        if (['task.completed', 'task.failed', 'task.conflict', 'task.cancelled'].includes(event.type)) {
          await reader.cancel();
          return events;
        }
      }
      if (done) return events;
    }
  } finally {
    clearTimeout(timeout);
  }
}

try {
  const model = await expectOk('/api/v1/model/status');
  assert(model.body.providerType === 'mock' && model.body.configured === true, 'Phase 2 E2E requires the configured mock provider.');

  const created = await expectOk('/api/v1/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Phase 2 E2E ${new Date().toISOString()}` }),
  });
  projectId = created.body.id;
  const initialRevisionId = created.body.currentRevisionId;

  const first = await createTask(initialRevisionId, '把首页改成安静、克制的产品落地页');
  const firstEvents = await collectEvents(first.taskId);
  assert(firstEvents.some(event => event.type === 'task.status' && event.data.status === 'RUNNING'), 'SSE missed RUNNING.');
  assert(firstEvents.some(event => event.type === 'task.progress'), 'SSE missed task progress.');
  assert(firstEvents.at(-1)?.type === 'task.completed', 'First design task did not complete.');
  const firstTask = await expectOk(`/api/v1/design-tasks/${first.taskId}`);
  assert(firstTask.body.status === 'SUCCEEDED' && firstTask.body.resultRevisionId, 'First task authority state is not SUCCEEDED.');
  const firstProject = await expectOk(`/api/v1/projects/${projectId}`);
  assert(firstProject.body.currentRevisionId === firstTask.body.resultRevisionId, 'First task did not publish its result revision.');
  const firstFile = await expectOk(`/api/v1/projects/${projectId}/file?path=index.html`);
  assert(firstFile.body.content.includes('把首页改成安静、克制的产品落地页'), 'Generated page does not contain the mock task result.');

  const replay = await collectEvents(first.taskId, 0);
  assert(replay.at(-1)?.type === 'task.completed', 'SSE replay did not recover the terminal event.');

  const second = await createTask(firstProject.body.currentRevisionId, '保留页面结构，把主标题改成更温暖的语气');
  const secondEvents = await collectEvents(second.taskId);
  assert(secondEvents.at(-1)?.type === 'task.completed', 'Second iterative design task did not complete.');
  const secondProject = await expectOk(`/api/v1/projects/${projectId}`);
  assert(secondProject.body.currentRevisionId !== firstProject.body.currentRevisionId, 'Second task did not create a new revision.');
  const secondFile = await expectOk(`/api/v1/projects/${projectId}/file?path=index.html`);
  assert(secondFile.body.content.includes('保留页面结构，把主标题改成更温暖的语气'), 'Second task did not use the latest page as its base.');

  const conflictTask = await createTask(secondProject.body.currentRevisionId, '为当前页增加一个简短的功能说明');
  const manualContent = secondFile.body.content.replace('</body>', '<!-- manual-wins -->\n</body>');
  const manual = await expectOk(`/api/v1/projects/${projectId}/file-operations`, {
    method: 'POST',
    body: JSON.stringify({
      baseRevisionId: secondProject.body.currentRevisionId,
      summary: '并发人工保存',
      operations: [{ type: 'upsert', path: 'index.html', content: manualContent }],
    }),
  });
  const conflictEvents = await collectEvents(conflictTask.taskId);
  assert(conflictEvents.at(-1)?.type === 'task.conflict', 'Concurrent manual save did not force an AI revision conflict.');
  const afterConflict = await expectOk(`/api/v1/projects/${projectId}`);
  assert(afterConflict.body.currentRevisionId === manual.body.revisionId, 'Conflicted AI task overwrote the manual revision.');

  const cancelledTask = await createTask(afterConflict.body.currentRevisionId, '这次任务将被取消');
  await expectOk(`/api/v1/design-tasks/${cancelledTask.taskId}/cancel`, { method: 'POST' });
  const cancelledEvents = await collectEvents(cancelledTask.taskId);
  assert(cancelledEvents.at(-1)?.type === 'task.cancelled', 'Cancelled task did not emit task.cancelled.');
  const afterCancel = await expectOk(`/api/v1/projects/${projectId}`);
  assert(afterCancel.body.currentRevisionId === afterConflict.body.currentRevisionId, 'Cancelled task changed the project revision.');

  const messages = await expectOk(`/api/v1/projects/${projectId}/messages`);
  assert(messages.body.items.filter(item => item.role === 'user').length === 4, 'Conversation did not persist every user instruction.');
  assert(messages.body.items.some(item => item.role === 'assistant'), 'Conversation is missing successful assistant summaries.');
  assert(messages.body.items.some(item => item.role === 'system-event'), 'Conversation is missing failure/cancellation system events.');

  console.log(JSON.stringify({
    status: 'passed',
    provider: model.body,
    flow: 'create -> SSE -> commit -> iterate -> replay -> conflict -> cancel -> messages',
    projectId,
  }, null, 2));
} finally {
  if (projectId) {
    const response = await fetch(`${webOrigin}/api/v1/projects/${projectId}`, { method: 'DELETE' }).catch(() => null);
    if (response && response.status !== 204) console.error(`Cleanup returned ${response.status}.`);
  }
}
