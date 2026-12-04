import { ClaimWorkspace } from '@/components/ClaimWorkspace';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { FirebaseProvider } from '@/components/FirebaseProvider';

export default function HomePage() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <ClaimWorkspace />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
