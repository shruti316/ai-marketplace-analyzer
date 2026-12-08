import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Tag,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  FileText,
  UserCheck,
} from 'lucide-react';
import { annotationService, AnnotationTask } from '../../services/annotationService';
import { Button } from '../../components/ui/Button';

export const AnnotationStudioPage: React.FC = () => {
  const [page, setPage] = useState<number>(1);
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedTask, setSelectedTask] = useState<AnnotationTask | null>(null);

  // Fetch annotation tasks
  const { data: tasksData, isLoading } = useQuery({
    queryKey: ['annotation-tasks', page, selectedStatus],
    queryFn: () =>
      annotationService.getTasks({
        page,
        limit: 10,
        status: selectedStatus === 'ALL' ? undefined : selectedStatus,
      }),
  });

  const totalPages = tasksData?.pagination?.totalPages || 1;
  const totalTasks = tasksData?.pagination?.total || 600;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ADJUDICATED':
        return { label: 'Adjudicated', class: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      case 'IN_REVIEW':
        return { label: 'In Review', class: 'bg-amber-50 text-amber-800 border-amber-200' };
      default:
        return { label: 'Pending Queue', class: 'bg-[#F1E8DD] text-[#39322D] border-[#E8DED3]' };
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn pb-16 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E8DED3]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#39322D] flex items-center gap-2">
            <Tag className="w-5 h-5 text-[#7A5448]" />
            <span>Human-in-the-Loop Annotation Studio</span>
          </h1>
          <p className="text-xs text-[#82776E] mt-1">
            Ground-truth curation queue, expert consensus scoring, and anomaly adjudication workflow
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#51463E] bg-[#FFFCF8] px-3.5 py-1.5 rounded-xl border border-[#E8DED3] shadow-xs">
          <UserCheck className="w-4 h-4 text-[#7A5448]" />
          <span>{totalTasks} Curated Evaluation Tasks</span>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center justify-between gap-3 bg-[#FFFCF8] p-4 rounded-2xl border border-[#E8DED3] shadow-soft">
        <div className="flex items-center gap-2 overflow-x-auto text-xs">
          {['ALL', 'ADJUDICATED', 'IN_REVIEW', 'PENDING'].map((st) => (
            <button
              key={st}
              onClick={() => {
                setSelectedStatus(st);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-xl font-medium whitespace-nowrap transition-all border ${
                selectedStatus === st
                  ? 'bg-[#39322D] text-white border-transparent'
                  : 'bg-[#F7F0E9] text-[#51463E] hover:bg-[#EADDE0] border-[#E8DED3]'
              }`}
            >
              {st === 'ALL' ? 'All Task Queues' : st.replace('_', ' ')}
            </button>
          ))}
        </div>

        <span className="text-[11px] font-mono text-[#82776E] hidden sm:block">
          Guidelines: v1.4_ONTOLOGY
        </span>
      </div>

      {/* Main Layout: Left Task Feed, Right Inspection Tray */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Task List (7 cols) */}
        <div className="lg:col-span-7 space-y-3">
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="p-5 rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] animate-pulse space-y-2">
                  <div className="h-4 bg-[#EADDE0] rounded w-1/3" />
                  <div className="h-3 bg-[#F1E8DD] rounded w-2/3" />
                </div>
              ))}
            </div>
          ) : tasksData?.items.map((task) => {
            const isSelected = selectedTask?.id === task.id;
            const badge = getStatusBadge(task.task_status);

            return (
              <div
                key={task.id}
                onClick={() => setSelectedTask(task)}
                className={`p-5 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#FFFCF8] border-[#7A5448] shadow-md ring-1 ring-[#7A5448]/20'
                    : 'bg-[#FFFCF8] border-[#E8DED3] hover:border-[#D9C9BC] hover:shadow-soft'
                }`}
              >
                <div className="flex items-center justify-between pb-2 border-b border-[#E8DCD0]">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] font-bold text-[#7A5448] bg-[#F1E8DD] px-2 py-0.5 rounded">
                      {task.id}
                    </span>
                    <span className="text-[11px] font-semibold uppercase text-[#82776E]">
                      {task.target_entity_type} • {task.marketplace}
                    </span>
                  </div>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${badge.class}`}>
                    {badge.label}
                  </span>
                </div>

                <div className="pt-2 space-y-1">
                  <p className="text-xs font-semibold text-[#39322D] line-clamp-1">
                    {task.product_title || task.canonical_product_id}
                  </p>
                  <p className="text-[11px] font-mono text-[#82776E]">
                    Target: {task.target_entity_id}
                  </p>
                </div>
              </div>
            );
          })}

          {/* Pagination */}
          <div className="flex items-center justify-between p-4 bg-[#FFFCF8] rounded-2xl border border-[#E8DED3] text-xs">
            <span className="text-[#82776E]">
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                disabled={page <= 1}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
                disabled={page >= totalPages}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* Task Detail Inspector (5 cols) */}
        <div className="lg:col-span-5 bg-[#FFFCF8] rounded-3xl border border-[#E8DED3] shadow-soft p-6 space-y-5 sticky top-20">
          {selectedTask ? (
            <div className="space-y-4">
              <div className="pb-3 border-b border-[#E8DED3]">
                <span className="text-[10px] uppercase font-bold tracking-wider text-[#82776E] block">
                  Task Inspection Panel
                </span>
                <h3 className="text-sm font-bold text-[#39322D] font-mono mt-0.5">
                  {selectedTask.id}
                </h3>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-[#82776E] font-medium">Canonical Product:</span>
                  <p className="font-mono text-[#7A5448] font-semibold mt-0.5">
                    {selectedTask.canonical_product_id}
                  </p>
                </div>
                <div>
                  <span className="text-[#82776E] font-medium">Target Entity:</span>
                  <p className="font-semibold text-[#39322D] mt-0.5">
                    {selectedTask.target_entity_type} ({selectedTask.target_entity_id})
                  </p>
                </div>
                <div>
                  <span className="text-[#82776E] font-medium">Target Guidelines Version:</span>
                  <p className="font-mono text-[#51463E] mt-0.5">
                    {selectedTask.target_guidelines_version}
                  </p>
                </div>
              </div>

              {/* Task Payload JSON Inspector */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-[#39322D] block">
                  Ground Truth Evidence Payload:
                </span>
                <pre className="p-3.5 rounded-xl bg-[#F7F0E9] border border-[#E8DED3] text-[11px] font-mono text-[#39322D] overflow-x-auto max-h-60">
                  {JSON.stringify(selectedTask.task_payload_json, null, 2)}
                </pre>
              </div>

              {/* Adjudication Status Info */}
              <div className="p-3.5 rounded-xl bg-[#F1E8DD] border border-[#E8DED3] text-xs text-[#51463E] space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-[#7A5448]">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Gold Standard Consensus</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Historical adjudication records anchor ground-truth labels across our Indian e-commerce benchmark partitions.
                </p>
              </div>
            </div>
          ) : (
            <div className="text-center py-12 space-y-2">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <h4 className="text-xs font-bold text-[#39322D]">Select a Task to Inspect</h4>
              <p className="text-[11px] text-[#82776E] max-w-xs mx-auto">
                Choose any annotation task from the queue to view its forensic payload, review metadata, and consensus record.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
