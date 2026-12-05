import { cruise, type IViolation } from 'dependency-cruiser';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const { forbidden, enhancedResolveOptions } = createRequire(import.meta.url)('./dependency-rules.cjs');

/**
 * Builds a throw-away source tree and returns the names of the architecture
 * rules it breaks. Proves that the rules enforcing module independence and
 * clean layering really catch violations (and do not flag legitimate code).
 */
async function violatedRules(files: Record<string, string>): Promise<string[]> {
  // realpath: on macOS the temp dir is a symlink (/var -> /private/var) and the
  // resolver reports real paths, which must sit under baseDir.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'arch-')));
  try {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    const result = await cruise(['src'], {
      baseDir: root,
      ruleSet: { forbidden },
      validate: true,
      tsPreCompilationDeps: true,
      enhancedResolveOptions,
    });
    const output = result.output as { summary: { violations: IViolation[] } };
    return [...new Set(output.summary.violations.map((v) => v.rule.name))].sort();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const deviceModule = {
  'src/modules/device/index.ts': "export { DeviceDirectory } from './application/device-directory.js';\n",
  'src/modules/device/application/device-directory.ts': 'export class DeviceDirectory {}\n',
  'src/modules/device/infrastructure/prisma-device.repository.ts': 'export class Repo {}\n',
  'src/modules/device/domain/device.ts': 'export class Device {}\n',
};

describe('architecture rules', () => {
  it('allows a module to use another module through its public index', async () => {
    expect(
      await violatedRules({
        ...deviceModule,
        'src/modules/ingestion/application/ingest.ts':
          "import { DeviceDirectory } from '../../device/index.js';\nexport const d = DeviceDirectory;\n",
      }),
    ).toEqual([]);
  });

  it('forbids reaching into another module internals', async () => {
    expect(
      await violatedRules({
        ...deviceModule,
        'src/modules/ingestion/application/ingest.ts':
          "import { Device } from '../../device/domain/device.js';\nexport const d = Device;\n",
      }),
    ).toEqual(['no-cross-module-internals']);
  });

  it('keeps the domain layer free of frameworks', async () => {
    expect(
      await violatedRules({
        'src/modules/device/domain/device.ts':
          "import { Injectable } from '@nestjs/common';\nexport const x = Injectable;\n",
      }),
    ).toEqual(['domain-is-framework-free']);
  });

  it('keeps use cases (application layer) free of frameworks, Nest DI included', async () => {
    expect(
      await violatedRules({
        'src/modules/device/application/use-cases/register-device.ts':
          "import { Injectable } from '@nestjs/common';\nexport const x = Injectable;\n",
      }),
    ).toEqual(['application-is-framework-free']);
  });

  it('keeps the domain layer independent of outer layers', async () => {
    expect(
      await violatedRules({
        ...deviceModule,
        'src/modules/device/domain/device.ts':
          "import { Repo } from '../infrastructure/prisma-device.repository.js';\nexport const r = Repo;\n",
      }),
    ).toEqual(['domain-depends-on-nothing-outward']);
  });

  it('keeps the application layer independent of infrastructure', async () => {
    expect(
      await violatedRules({
        ...deviceModule,
        'src/modules/device/application/device-directory.ts':
          "import { Repo } from '../infrastructure/prisma-device.repository.js';\nexport class DeviceDirectory { r = Repo; }\n",
      }),
    ).toEqual(['application-not-to-infrastructure']);
  });

  it('keeps the shared kernel free of business modules', async () => {
    expect(
      await violatedRules({
        ...deviceModule,
        'src/shared/result.ts':
          "import { Device } from '../modules/device/index.js';\nexport const d = Device;\n",
      }),
    ).toEqual(['shared-kernel-is-business-free']);
  });

  it('keeps event contracts self-contained, so they can move to their own package', async () => {
    expect(
      await violatedRules({
        ...deviceModule,
        'src/contracts/telemetry.v1.ts':
          "import { Device } from '../modules/device/index.js';\nexport const d = Device;\n",
        'src/modules/device/application/uses-contract.ts':
          "import { t } from '../../../contracts/telemetry.v1.js';\nexport const u = t;\n",
      }),
    ).toEqual(['contracts-are-self-contained']);
  });

  it('keeps use cases independent: shared logic lives in application/support', async () => {
    const files = {
      'src/modules/device/application/use-cases/get-device.ts': 'export class GetDevice {}\n',
      'src/modules/device/application/support/device-access.ts':
        'export const loadVisibleDevice = () => null;\n',
    };

    expect(
      await violatedRules({
        ...files,
        'src/modules/device/application/use-cases/list-devices.ts':
          "import { loadVisibleDevice } from '../support/device-access.js';\nexport const l = loadVisibleDevice;\n",
        'src/modules/device/application/use-cases/devices.spec.ts':
          "import { GetDevice } from './get-device.js';\nexport const g = GetDevice;\n",
      }),
    ).toEqual([]);
    expect(
      await violatedRules({
        ...files,
        'src/modules/device/application/use-cases/list-devices.ts':
          "import { GetDevice } from './get-device.js';\nexport const l = GetDevice;\n",
      }),
    ).toEqual(['use-cases-are-independent']);
  });

  it('forbids circular dependencies', async () => {
    expect(
      await violatedRules({
        'src/modules/device/domain/a.ts': "import { b } from './b.js';\nexport const a = () => b;\n",
        'src/modules/device/domain/b.ts': "import { a } from './a.js';\nexport const b = () => a;\n",
      }),
    ).toEqual(['no-circular']);
  });
});
