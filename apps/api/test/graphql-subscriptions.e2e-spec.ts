import type { INestApplication } from '@nestjs/common';
import { Args, Mutation, Resolver, Subscription } from '@nestjs/graphql';
import { Module } from '@nestjs/common';
import { createClient, type Client } from 'graphql-ws';
import WebSocket from 'ws';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestApp } from './support/test-app.js';
import { GraphqlPubSub } from '../src/platform/graphql/pubsub.js';
import { Public } from '../src/platform/auth/auth.decorators.js';

/**
 * Test-only resolver: proves graphql-ws subscriptions work on the NodeAdapter.
 * Public on purpose: this checks the transport; authenticated subscriptions
 * (token in connectionParams) are covered with the realtime module.
 */
@Public()
@Resolver()
class EchoResolver {
  constructor(private readonly pubSub: GraphqlPubSub) {}

  @Mutation(() => Boolean)
  async publishEcho(@Args('message') message: string): Promise<boolean> {
    await this.pubSub.publish('echo', { echoed: message });
    return true;
  }

  @Subscription(() => String)
  echoed() {
    return this.pubSub.asyncIterableIterator('echo');
  }
}

@Module({ providers: [EchoResolver] })
class EchoTestModule {}

describe('GraphQL subscriptions over graphql-ws (NodeAdapter)', () => {
  let app: INestApplication;
  let client: Client;

  beforeAll(async () => {
    app = await createTestApp({}, [EchoTestModule]);
    await app.listen(0);
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    client = createClient({
      url: `ws://127.0.0.1:${port}/graphql`,
      webSocketImpl: WebSocket,
      lazy: false,
    });
  });

  afterAll(async () => {
    await client.dispose();
    await app.close();
  });

  it('delivers a published event to a subscriber', async () => {
    const received = new Promise<unknown>((resolve, reject) => {
      const unsubscribe = client.subscribe(
        { query: 'subscription { echoed }' },
        {
          next: (msg) => {
            unsubscribe();
            resolve(msg);
          },
          error: reject,
          complete: () => undefined,
        },
      );
    });

    // Give the server a moment to register the subscription before publishing.
    await new Promise((r) => setTimeout(r, 200));
    await client.iterate({ query: 'mutation { publishEcho(message: "hello") }' }).next();

    await expect(received).resolves.toEqual({ data: { echoed: 'hello' } });
  });
});
