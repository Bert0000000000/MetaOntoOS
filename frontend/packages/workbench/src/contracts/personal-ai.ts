/** Non-authoritative match assertion. The verified cookie remains the sole owner authority. */
export const PERSONAL_AI_ACCOUNT_MATCH_HEADER = 'X-MetaOntoOS-Account-Match';
export const isPersonalAiAccountMatch = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(value);
export type PersonalAiProviderKind = 'deepseek' | 'openai-compatible';
export interface PersonalAiProvider {
  id: string; name: string; kind: PersonalAiProviderKind; baseUrl: string;
  models: string[]; hasApiKey: boolean; credentialVersion: number; updatedAt: string;
}
export interface PersonalAiState {
  revision: number; providers: PersonalAiProvider[];
  defaultProviderId: string | null; defaultModel: string | null;
}
export interface PersonalAiSnapshot {
  state: PersonalAiState;
  runtime: { status: 'not-connected'; appliedRevision: null };
}
export type PersonalAiCommand =
  | { revision: number; action: 'provider-save'; payload: {
      id: string; name: string; kind: PersonalAiProviderKind; baseUrl: string;
      models: string[]; apiKey?: string; removeApiKey?: boolean;
    } }
  | { revision: number; action: 'provider-delete'; payload: { id: string } }
  | { revision: number; action: 'default-set'; payload: { providerId: string; model: string } };
export interface PersonalAiService {
  load(signal?: AbortSignal): Promise<PersonalAiSnapshot>;
  command(input: PersonalAiCommand, signal?: AbortSignal): Promise<PersonalAiSnapshot>;
}
