import type { Metadata } from 'next';
import { LoginForm } from '@/components/organisms/login-form';
import { AuthTemplate } from '@/components/templates/auth-template';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <AuthTemplate title="Welcome back" description="Sign in to manage your wallet and loans.">
      <LoginForm />
    </AuthTemplate>
  );
}
