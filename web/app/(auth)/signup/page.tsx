import type { Metadata } from 'next';
import { SignupForm } from '@/components/organisms/signup-form';
import { AuthTemplate } from '@/components/templates/auth-template';

export const metadata: Metadata = { title: 'Create account' };

export default function SignupPage() {
  return (
    <AuthTemplate title="Create your account" description="It takes a minute. You get a wallet straight away.">
      <SignupForm />
    </AuthTemplate>
  );
}
