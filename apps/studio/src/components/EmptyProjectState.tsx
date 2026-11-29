import { FolderPlus, Plus, type LucideIcon } from 'lucide-react';

interface EmptyProjectStateProps {
  title?: string;
  description: string;
  icon?: LucideIcon;
  onOpenNewProject?: () => void;
}

export function EmptyProjectState({
  title = 'No project selected',
  description,
  icon: Icon = FolderPlus,
  onOpenNewProject,
}: EmptyProjectStateProps) {
  return (
    <div
      data-testid="empty-project-state"
      className="min-h-[calc(100vh-140px)] w-full flex items-center justify-center px-6 py-10"
    >
      <div className="w-full max-w-[440px] bg-white p-8 border border-[#ebebeb] rounded-[8px] flex flex-col items-center text-center">
        <div className="w-9 h-9 mb-3 flex items-center justify-center bg-[#fafafa] text-[#666666] border border-[#ebebeb] rounded-[6px]">
          <Icon size={16} strokeWidth={1.5} />
        </div>
        <h2 className="text-[14px] font-medium text-[#171717]">{title}</h2>
        <p className="text-[13px] text-[#666666] mt-1 leading-[1.5]">{description}</p>
        {onOpenNewProject ? (
          <button
            type="button"
            onClick={onOpenNewProject}
            className="mt-4 h-8 px-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-white bg-[#171717] hover:bg-[#383838] rounded-[6px] cursor-pointer"
          >
            <Plus size={14} strokeWidth={1.5} />
            <span>New Project</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
