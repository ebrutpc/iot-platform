import { randomUUID } from 'node:crypto';
import Pulsar from 'pulsar-client';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';

/** Pulsar standalone, same image as docker-compose. Starts in ~5-30 s. */
export async function startPulsar(): Promise<{ container: StartedTestContainer; url: string }> {
  const container = await new GenericContainer('apachepulsar/pulsar:4.0.14')
    .withCommand(['bin/pulsar', 'standalone', '--no-functions-worker', '--no-stream-storage'])
    .withEnvironment({ PULSAR_MEM: '-Xms256m -Xmx256m -XX:MaxDirectMemorySize=128m' })
    .withExposedPorts(6650, 8080)
    .withWaitStrategy(Wait.forHttp('/admin/v2/brokers/health', 8080).forStatusCode(200))
    .withStartupTimeout(180_000)
    .start();
  return { container, url: `pulsar://${container.getHost()}:${container.getMappedPort(6650)}` };
}

export function testPulsarClient(url: string): Pulsar.Client {
  return new Pulsar.Client({ serviceUrl: url, operationTimeoutSeconds: 10, log: () => {} });
}

/**
 * Subscribes to a topic from its beginning (a fresh subscription per call),
 * so a test sees what is published after it, whatever ran before it.
 */
export async function listen(client: Pulsar.Client, topic: string) {
  const consumer = await client.subscribe({
    topic,
    subscription: `test-${randomUUID()}`,
    subscriptionType: 'Exclusive',
    subscriptionInitialPosition: 'Earliest',
  });

  return {
    /** Next message matching `predicate` (others are skipped); fails after `timeoutMs`. */
    async next(predicate: (body: any) => boolean = () => true, timeoutMs = 10_000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const message = await consumer
          .receive(Math.max(1, deadline - Date.now()))
          .catch(() => null);
        if (!message) break;
        await consumer.acknowledge(message);
        const body = JSON.parse(message.getData().toString());
        if (predicate(body)) return { body, message };
      }
      throw new Error(`no matching message on ${topic} within ${timeoutMs} ms`);
    },
    close: () => consumer.close(),
  };
}
