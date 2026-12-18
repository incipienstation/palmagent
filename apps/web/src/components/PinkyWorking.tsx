import { MarkGithubIcon } from "@primer/octicons-react/MarkGithubIcon";
import { AlarmClock, BookOpen, Brain, CalendarDays, ClipboardList, Clock, FilePenLine, GitBranch,
  Globe, Image, Mail, PenLine, Search, SquareTerminal, TestTubeDiagonal } from "lucide-react";
import type { PinkyOperation } from "@palmagent/shared";
import { usePinkyLanguage } from "../pinky-language";

const operations = {
  github: [MarkGithubIcon, "Checking GitHub", "GitHub 확인 중"],
  git: [GitBranch, "Working with Git", "Git 작업 중"],
  web: [Globe, "Browsing the web", "웹 검색 중"],
  search: [Search, "Searching", "검색 중"],
  read: [BookOpen, "Reading files", "파일 읽는 중"],
  edit: [FilePenLine, "Editing files", "파일 수정 중"],
  terminal: [SquareTerminal, "Running a command", "명령 실행 중"],
  test: [TestTubeDiagonal, "Running tests", "테스트 중"],
  image: [Image, "Creating an image", "이미지 생성 중"],
  reminder: [AlarmClock, "Setting a reminder", "리마인더 설정 중"],
  memory: [Brain, "Updating memory", "기억 업데이트 중"],
  status: [ClipboardList, "Checking work", "작업 현황 확인 중"],
  calendar: [CalendarDays, "Working with Calendar", "캘린더 작업 중"],
  mail: [Mail, "Working with Gmail", "Gmail 작업 중"],
  report: [PenLine, "Preparing an update", "결과 정리 중"],
  queued: [Clock, "Waiting to start", "시작 대기 중"],
} as const satisfies Record<PinkyOperation, readonly [unknown, string, string]>;

export function PinkyWorking({ operation }: { operation?: PinkyOperation }) {
  const ko = usePinkyLanguage() === "ko";
  const entry = operation && Object.hasOwn(operations, operation) ? operations[operation] : undefined;
  const Icon = entry?.[0];
  const label = entry?.[ko ? 2 : 1];
  return <div role="status" aria-label={ko ? "Pinky가 작업 중" : "Pinky is working"} title={label}
    className="mb-2 flex h-10 w-fit items-center gap-2 rounded-full bg-muted px-3.5 text-foreground">
    {Icon && <Icon size={16} aria-hidden />}
    <span className="sr-only">{label}</span>
    <span className="flex gap-1 text-muted-foreground" aria-hidden>
      {[0, 1, 2].map(i => <span key={i} className="size-2 rounded-full bg-current opacity-60 motion-safe:animate-pulse"
        style={{ animationDelay: i * 160 + "ms", animationDuration: "1.2s" }} />)}
    </span>
  </div>;
}
