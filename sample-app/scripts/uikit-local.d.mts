export declare const DEFAULT_BUILD_MODE: 'production';

export declare function shouldUseLocalUIKit(options: {
  mode: string;
  env?: Record<string, string | undefined>;
  processEnv?: Record<string, string | undefined>;
}): boolean;

export declare function resolveUseLocalUIKit(
  mode: string,
  envDir: string,
  processEnv?: Record<string, string | undefined>
): boolean;
