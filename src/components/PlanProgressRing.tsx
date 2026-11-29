import React from 'react';
import { cn } from '../lib/utils';
import { PlanSubtask } from '../types';

interface PlanProgressRingProps {
  status?: 'todo' | 'in-progress' | 'done' | string;
  subtasks?: PlanSubtask[] | any[];
  size?: 'sm' | 'md' | 'lg';
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

export const getPlanCompletionPercent = (
  status?: string,
  subtasks?: PlanSubtask[] | any[]
): { percent: number; totalSub: number; doneSub: number } => {
  const totalSub = Array.isArray(subtasks) ? subtasks.length : 0;
  const doneSub = totalSub > 0 ? subtasks!.filter((st: any) => Boolean(st?.completed)).length : 0;

  if (totalSub > 0) {
    return {
      percent: Math.round((doneSub / totalSub) * 100),
      totalSub,
      doneSub,
    };
  }

  return {
    percent: status === 'done' ? 100 : 0,
    totalSub: 0,
    doneSub: 0,
  };
};

export const PlanProgressRing: React.FC<PlanProgressRingProps> = ({
  status,
  subtasks,
  size = 'md',
  onClick,
  className,
}) => {
  const { percent, totalSub, doneSub } = getPlanCompletionPercent(status, subtasks);

  const dims =
    size === 'sm'
      ? { box: 40, r: 15.5, stroke: 3.5, wrapper: 'w-10 h-10', text: 'text-[9.5px]' }
      : size === 'lg'
        ? { box: 56, r: 22.5, stroke: 4.5, wrapper: 'w-13 h-13 md:w-14 md:h-14', text: 'text-[11px] md:text-xs' }
        : { box: 48, r: 19, stroke: 4, wrapper: 'w-11 h-11 md:w-12 md:h-12', text: 'text-[10px] md:text-[11px]' };

  const center = dims.box / 2;
  const circumference = 2 * Math.PI * dims.r;
  const dashOffset = circumference - (Math.min(100, Math.max(0, percent)) / 100) * circumference;

  const isDone = percent === 100;
  const isStarted = percent > 0 && percent < 100;

  const tooltip =
    totalSub > 0
      ? `Hoàn thành ${doneSub}/${totalSub} hạng mục con (${percent}%). Bấm để ${isDone ? 'bỏ hoàn thành' : 'hoàn thành tất cả'}`
      : isDone
        ? 'Đã hoàn thành (100%). Bấm để chuyển về Chờ làm'
        : 'Chưa hoàn thành (0%). Bấm để đánh dấu hoàn thành';

  return (
    <button
      type="button"
      onClick={onClick}
      title={tooltip}
      aria-label={tooltip}
      className={cn(
        'relative inline-flex items-center justify-center rounded-full shrink-0 transition-transform active:scale-90 touch-manipulation select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
        dims.wrapper,
        isDone
          ? 'bg-emerald-50/80 hover:bg-emerald-100/70'
          : isStarted
            ? 'bg-indigo-50/50 hover:bg-indigo-50'
            : 'bg-slate-50/80 hover:bg-slate-100',
        className
      )}
    >
      <svg
        viewBox={`0 0 ${dims.box} ${dims.box}`}
        className="w-full h-full -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={center}
          cy={center}
          r={dims.r}
          fill="none"
          strokeWidth={dims.stroke}
          className={cn(
            isDone ? 'stroke-emerald-100' : isStarted ? 'stroke-indigo-100' : 'stroke-slate-200'
          )}
        />
        <circle
          cx={center}
          cy={center}
          r={dims.r}
          fill="none"
          strokeWidth={dims.stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={cn(
            'transition-all duration-500 ease-out',
            isDone ? 'stroke-emerald-500' : isStarted ? 'stroke-indigo-600' : 'stroke-slate-300'
          )}
        />
      </svg>
      <span
        className={cn(
          'absolute inset-0 flex items-center justify-center font-black tabular-nums tracking-tight leading-none',
          dims.text,
          isDone ? 'text-emerald-700' : isStarted ? 'text-indigo-700' : 'text-slate-500'
        )}
      >
        {percent}%
      </span>
    </button>
  );
};
