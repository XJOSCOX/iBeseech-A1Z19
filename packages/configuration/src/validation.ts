import { z } from 'zod';

export type EnvironmentInput = Readonly<Record<string, string | undefined>>;

export interface ConfigurationIssue {
  readonly variable: string;
  readonly code: 'missing' | 'invalid' | 'protected' | 'prerequisite';
  readonly severity: 'fatal' | 'feature';
}

export type ConfigurationAccess<T> =
  | { readonly status: 'configured'; readonly value: T }
  | {
      readonly status: 'unavailable';
      readonly issues: readonly ConfigurationIssue[];
    };

export const decimalInteger = z
  .string()
  .refine((value) => value === value.trim() && /^\d+$/.test(value))
  .transform(Number)
  .pipe(z.int().nonnegative());

export const nonemptyText = z
  .string()
  .min(1)
  .refine(
    (value) =>
      value === value.trim() &&
      [...value].every((char) => char >= ' ' && char !== '\x7f'),
  );

const booleanText = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

interface ReadOptions<T> {
  readonly required?: boolean;
  readonly emptyIsMissing?: boolean;
  readonly severity?: ConfigurationIssue['severity'];
  readonly defaultValue?: T;
}

export class EnvironmentReader {
  readonly issues: ConfigurationIssue[] = [];

  constructor(private readonly input: EnvironmentInput) {}

  addIssue(
    variable: string,
    code: ConfigurationIssue['code'],
    severity: ConfigurationIssue['severity'] = 'feature',
  ): void {
    this.issues.push({ variable, code, severity });
  }

  read<T>(
    variable: string,
    schema: z.ZodType<T>,
    options: ReadOptions<NoInfer<T>> = {},
  ): T | undefined {
    const value = this.input[variable];
    if (value === undefined || (value === '' && options.emptyIsMissing)) {
      if (options.required)
        this.addIssue(variable, 'missing', options.severity);
      return options.defaultValue;
    }

    const result = schema.safeParse(value);
    if (result.success) return result.data;
    this.addIssue(variable, 'invalid', options.severity);
    return undefined;
  }

  flag(variable: string, malformedFallback = false): boolean {
    return (
      this.read(variable, booleanText) ??
      (this.input[variable] !== undefined && malformedFallback)
    );
  }

  permittedFlag(variable: string, permitted: boolean): boolean {
    const requested = this.flag(variable);
    if (requested && !permitted) this.addIssue(variable, 'protected');
    return requested && permitted;
  }

  unavailable(variable: string): ConfigurationIssue {
    return (
      this.issues.find((issue) => issue.variable === variable) ?? {
        variable,
        code: 'missing',
        severity: 'feature',
      }
    );
  }
}

export function parsedUrl(value: string): URL | undefined {
  if (
    !value ||
    /\s/.test(value) ||
    value.includes('\\') ||
    !nonemptyText.safeParse(value).success
  ) {
    return undefined;
  }
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}
