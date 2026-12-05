import type { FactoryProvider, InjectionToken } from '@nestjs/common';

/**
 * Registers a framework-free class (a use case, a facade) with Nest, under the
 * class itself as token. The class carries no decorators; this provider says
 * which tokens fill its constructor, in order.
 *
 * Guard: the token count must match the constructor's parameter count, so a
 * forgotten dependency fails at startup instead of as `undefined` at runtime.
 * (The order is checked by the tests that exercise the wiring end to end.)
 */
export function provideClass<T>(
  type: new (...args: never[]) => T,
  inject: InjectionToken[],
): FactoryProvider<T> & { useFactory: (...args: unknown[]) => T } {
  if (type.length !== inject.length) {
    throw new Error(
      `${type.name} takes ${type.length} constructor arguments but ${inject.length} token(s) were given`,
    );
  }
  const Type = type as unknown as new (...args: unknown[]) => T;
  return { provide: type, inject, useFactory: (...args: unknown[]) => new Type(...args) };
}
