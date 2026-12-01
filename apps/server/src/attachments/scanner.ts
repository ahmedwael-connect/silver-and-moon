export interface MalwareScanInput {
  buffer: Buffer;
  filename: string;
  mimeType: string;
}

export interface MalwareScanResult {
  clean: boolean;
  reason?: string;
}

export interface MalwareScanner {
  scan(input: MalwareScanInput): Promise<MalwareScanResult>;
}

export class NoopMalwareScanner implements MalwareScanner {
  async scan(): Promise<MalwareScanResult> {
    return { clean: true };
  }
}
