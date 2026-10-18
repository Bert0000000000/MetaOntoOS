export interface AccountConfig { mode: 'account'; bootstrapRequired: boolean; bootstrapEmail: string; bootstrapAuthorized?: boolean; personalRuntime?: boolean }
export type LoginConfig = AccountConfig | { mode: 'preview' };
export interface AccountUser { id: string; email: string; principalId: string; label: string }
export interface AccountSession { user: AccountUser; expiresAt: string }
export interface LoginAccount { id: string; principalId: string; email: string }
export interface AccountCredentials { email: string; password: string }
export interface InitializeAccount extends AccountCredentials { bootstrapToken?: string }
export interface CreateLoginAccount extends AccountCredentials { principalId: string }
export interface AuthService {
  config(signal?: AbortSignal): Promise<LoginConfig>;
  authorizeBootstrap(input:{bootstrapToken:string},signal?:AbortSignal):Promise<void>;
  login(input: AccountCredentials, signal?: AbortSignal): Promise<AccountSession>;
  initialize(input: InitializeAccount, signal?: AbortSignal): Promise<AccountSession>;
  session(signal?: AbortSignal): Promise<AccountSession | null>;
  logout(signal?: AbortSignal): Promise<void>;
  accounts(signal?: AbortSignal): Promise<LoginAccount[]>;
  createAccount(input: CreateLoginAccount, signal?: AbortSignal): Promise<LoginAccount>;
}
