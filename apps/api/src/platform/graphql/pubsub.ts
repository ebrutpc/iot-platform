import { Injectable } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';

/**
 * In-process PubSub that feeds GraphQL subscriptions.
 *
 * A single instance is enough while the API runs as one process. When it is
 * scaled out, only this provider is swapped for a broker-backed engine (Redis,
 * or the Pulsar consumers that already fan events in): resolvers keep calling
 * `asyncIterableIterator()` and `publish()` unchanged.
 */
@Injectable()
export class GraphqlPubSub extends PubSub {}
