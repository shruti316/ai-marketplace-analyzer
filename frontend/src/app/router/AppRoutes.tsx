import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AppLayout } from '../layouts/AppLayout';
import { ProtectedRoute } from './ProtectedRoute';
import { LoginPage } from '../../features/auth/LoginPage';
import { useAuth } from '../../hooks/useAuth';
import { Loader2 } from 'lucide-react';

const DashboardPage = lazy(() =>
  import('../../features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const InvestigationWorkspacePage = lazy(() =>
  import('../../features/investigation/InvestigationWorkspacePage').then((m) => ({
    default: m.InvestigationWorkspacePage,
  }))
);
const InvestigationDetailPage = lazy(() =>
  import('../../features/investigation/InvestigationDetailPage').then((m) => ({
    default: m.InvestigationDetailPage,
  }))
);
const InvestigationsHistoryPage = lazy(() =>
  import('../../features/investigation/InvestigationsHistoryPage').then((m) => ({
    default: m.InvestigationsHistoryPage,
  }))
);
const OverviewPage = lazy(() =>
  import('../../features/dashboard/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const ProductIntelligencePage = lazy(() =>
  import('../../features/products/ProductIntelligencePage').then((m) => ({
    default: m.ProductIntelligencePage,
  }))
);
const EvidenceExplorerPage = lazy(() =>
  import('../../features/evidence/EvidenceExplorerPage').then((m) => ({
    default: m.EvidenceExplorerPage,
  }))
);
const ComparisonsPage = lazy(() =>
  import('../../features/comparisons/ComparisonsPage').then((m) => ({ default: m.ComparisonsPage }))
);
const AnnotationStudioPage = lazy(() =>
  import('../../features/annotations/AnnotationStudioPage').then((m) => ({
    default: m.AnnotationStudioPage,
  }))
);
const ModelInsightsPage = lazy(() =>
  import('../../features/model-insights/ModelInsightsPage').then((m) => ({
    default: m.ModelInsightsPage,
  }))
);
const AssistantPage = lazy(() =>
  import('../../features/assistant/AssistantPage').then((m) => ({ default: m.AssistantPage }))
);
const SettingsPage = lazy(() =>
  import('../../features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const VisionLabPage = lazy(() =>
  import('../../features/vision/VisionLabPage').then((m) => ({ default: m.VisionLabPage }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-[#82776E]">
    <Loader2 className="w-6 h-6 animate-spin text-[#7A5448]" />
    <span className="text-xs font-mono tracking-wide">Loading workspace view...</span>
  </div>
);

const RootIndexRedirect: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen w-screen flex flex-col items-center justify-center bg-[#F8F4EE]">
        <Loader2 className="w-6 h-6 animate-spin text-[#7A5448]" />
      </div>
    );
  }

  return <Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />;
};

export const AppRoutes: React.FC = () => {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        {/* Root Entry Point: Authenticated -> /dashboard, Unauthenticated -> /login */}
        <Route path="/" element={<RootIndexRedirect />} />

        {/* Standalone Authentication Routes */}
        <Route path="/login" element={<LoginPage defaultMode="signin" />} />
        <Route path="/register" element={<LoginPage defaultMode="register" />} />
        <Route path="/signup" element={<LoginPage defaultMode="register" />} />

        {/* Protected Main Application Layout */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/scanner" element={<InvestigationWorkspacePage />} />
            <Route path="/vision-lab" element={<VisionLabPage />} />
            <Route path="/investigate" element={<InvestigationWorkspacePage />} />
            <Route path="/investigate/:id" element={<InvestigationDetailPage />} />
            <Route path="/products" element={<ProductIntelligencePage />} />
            <Route path="/comparisons" element={<ComparisonsPage />} />
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/evidence" element={<EvidenceExplorerPage />} />
            <Route path="/investigations" element={<InvestigationsHistoryPage />} />
            <Route path="/model-insights" element={<ModelInsightsPage />} />
            <Route path="/annotations" element={<AnnotationStudioPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        {/* Catch-all redirect */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
};
