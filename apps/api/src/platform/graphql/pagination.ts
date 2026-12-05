import { type Type } from '@nestjs/common';
import { ArgsType, Field, Int, ObjectType } from '@nestjs/graphql';
import { MAX_PAGE_SIZE, type Page } from '../../shared/pagination/page.js';

@ObjectType()
export class PageInfo {
  @Field(() => String, { nullable: true, description: 'Pass as `after` to get the next page.' })
  endCursor: string | null;

  @Field()
  hasNextPage: boolean;
}

/** Arguments of every paginated list: `first` items after the `after` cursor. */
@ArgsType()
export class PageArgs {
  @Field(() => Int, { defaultValue: 20, description: `1-${MAX_PAGE_SIZE}` })
  first: number;

  @Field(() => String, { nullable: true })
  after?: string | null;
}

export interface Connection<T> {
  nodes: T[];
  pageInfo: PageInfo;
}

/** Builds a `<Name>Connection { nodes, pageInfo }` type for a node type. */
export function Paginated<T>(nodeType: Type<T>): Type<Connection<T>> {
  @ObjectType({ isAbstract: true })
  abstract class ConnectionType implements Connection<T> {
    @Field(() => [nodeType])
    nodes: T[];

    @Field(() => PageInfo)
    pageInfo: PageInfo;
  }
  return ConnectionType as Type<Connection<T>>;
}

export function toConnection<T, N>(page: Page<T>, map: (item: T) => N): Connection<N> {
  return {
    nodes: page.items.map(map),
    pageInfo: { endCursor: page.endCursor, hasNextPage: page.hasNextPage },
  };
}
