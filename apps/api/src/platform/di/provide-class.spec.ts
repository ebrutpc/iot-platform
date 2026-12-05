import { provideClass } from './provide-class.js';

class Greeter {
  constructor(
    private readonly greeting: string,
    private readonly name: string,
  ) {}
  greet() {
    return `${this.greeting}, ${this.name}`;
  }
}

describe('provideClass', () => {
  it('registers a plain class under its own token, built from the injected values', () => {
    const provider = provideClass(Greeter, ['GREETING', 'NAME']);

    expect(provider.provide).toBe(Greeter);
    expect(provider.inject).toEqual(['GREETING', 'NAME']);
    expect((provider.useFactory('Hello', 'Ada') as Greeter).greet()).toBe('Hello, Ada');
  });

  it('fails at startup when the token list does not match the constructor', () => {
    expect(() => provideClass(Greeter, ['GREETING'])).toThrow(
      /Greeter takes 2 constructor arguments but 1 token/,
    );
  });
});
