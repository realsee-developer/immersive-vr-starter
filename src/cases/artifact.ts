// Browser reads only locally prepared files for the confirmed flow. No submission endpoint.
export async function readArtifact(file: string): Promise<Blob> {
  const flow = new URLSearchParams(location.hash.slice(1)).get('flow') || 'local';
  const response = await fetch('/api/team/artifact', {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({flow, file}),
  });
  if (!response.ok) throw new Error('Export not ready. Confirm the scene and finish the export in your coding tool.');
  return response.blob();
}
