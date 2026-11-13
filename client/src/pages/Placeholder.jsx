import { PageHeader } from '../components/layout/PageHeader.jsx';
import { Button, EmptyState, Panel } from '../components/ui';
import { AuthLayout } from './auth/AuthLayout.jsx';

// A screen that hasn't been rebuilt in the new design yet. Its route and role checks are already in
// place (App.jsx), so navigation and permissions work while the screens are redesigned one by one.
export function Placeholder({ title }) {
  return (
    <>
      <PageHeader title={title} />
      <Panel>
        <EmptyState icon="templates" title="Being redesigned">
          This screen is coming back in the new design soon.
        </EmptyState>
      </Panel>
    </>
  );
}

// The same for the signed-out password reset screen
export function ResetPassword() {
  return (
    <AuthLayout title="Reset password" subtitle="This screen is being redesigned and will be back soon.">
      <Button to="/login" variant="secondary">
        Back to sign in
      </Button>
    </AuthLayout>
  );
}

export function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" />
      <Panel>
        <EmptyState
          icon="search"
          title="There’s nothing here"
          action={
            <Button to="/" variant="primary">
              Go to your home page
            </Button>
          }
        >
          The link may be old, or the page may have moved.
        </EmptyState>
      </Panel>
    </>
  );
}
