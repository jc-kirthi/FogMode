import { Amplify } from 'aws-amplify';
import { fetchAuthSession, getCurrentUser } from 'aws-amplify/auth';

export interface CognitoPublicConfig {
  userPoolId: string;
  userPoolClientId: string;
  region: string;
}

export function getCognitoPublicConfig(): CognitoPublicConfig | null {
  const userPoolId = (import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined)?.trim();
  const userPoolClientId = (import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID as string | undefined)?.trim();
  const region = (import.meta.env.VITE_AWS_REGION as string | undefined)?.trim() || 'ap-south-1';
  if (!userPoolId || !userPoolClientId) return null;
  return { userPoolId, userPoolClientId, region };
}

export function configureCognito(config: CognitoPublicConfig): void {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.userPoolClientId,
      },
    },
  });
}

export async function getAuthenticatedIdToken(): Promise<string | null> {
  try {
    await getCurrentUser();
    const session = await fetchAuthSession();
    return session.tokens?.idToken?.toString() || null;
  } catch {
    return null;
  }
}
