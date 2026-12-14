import { requestApi } from '../../../../src/api';
import { readArtifact } from '../../../../src/cases/artifact';
import { useLocalScene } from './showcase-scene';

const selection = new URLSearchParams(location.hash.slice(1));
const handle = selection.get('scene');
const flow = selection.get('flow') || 'local';
const confirmation = '/api/team/confirmed-scene?' + new URLSearchParams({ flow });
if (handle) {
  const name = selection.get('name') || 'Team VR';
  useLocalScene({
    name,
    readModel: () => readArtifact('model.glb'),
    readScan: () => readArtifact('cloud.json'),
    ready() {
      if (selection.get('confirmed') !== '1') return;
      void requestApi(confirmation, { method: 'POST', body: JSON.stringify({sceneHandle: handle}) })
        .catch(() => alert('Your VR opened but could not be confirmed. Please select it again.'));
    },
  });
}

export async function requestShowcaseData<T>(slug: string, operation: string, signal: AbortSignal): Promise<T> {
  const data = handle === null ? {} : { sceneHandle: handle };
  return requestApi<T>('/api/case/' + slug + '/' + operation, {
    method: 'POST', signal, body: JSON.stringify(data),
  });
}

export async function loadShowcaseWork(slug: string, signal: AbortSignal) {
  return (await requestShowcaseData<{work: unknown}>(slug, 'work', signal)).work;
}
