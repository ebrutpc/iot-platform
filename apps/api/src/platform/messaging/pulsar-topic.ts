/** Full topic name: persistent://<tenant>/<namespace>/<name>. */
export function pulsarTopic(namespace: string, name: string): string {
  return `persistent://${namespace}/${name}`;
}
