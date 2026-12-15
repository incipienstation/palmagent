import { useState, type RefObject } from "react";
import type { PinkyLanguage } from "@palmagent/shared";
import { savePinkyLanguage, usePinkyLanguage, usePinkyLanguageQuery } from "../pinky-language";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet";
import { Pending } from "./ui/spinner";

export function PinkyLanguageSheet({ trigger, onClose }: { trigger: RefObject<HTMLButtonElement | null>; onClose(): void }) {
  const ko = usePinkyLanguage() === "ko";
  const query = usePinkyLanguageQuery(true);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function select(language: PinkyLanguage) {
    if (saving || language === query.data) return;
    setSaving(true);
    setFailed(false);
    try {
      await savePinkyLanguage(language);
      onClose();
    } catch {
      setFailed(true);
      void query.refetch();
    } finally { setSaving(false); }
  }
  return <Sheet open onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <SheetContent onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}>
      <SheetHeader>
        <SheetTitle>{ko ? "언어" : "Language"}</SheetTitle>
        <SheetDescription>{ko ? "모든 기기에서 Pinky 대화, 프로젝트 소식, 리마인더에 적용됩니다." :
          "Applies to Pinky chats, project check-ins, and reminders on all your devices."}</SheetDescription>
      </SheetHeader>
      <SheetBody className="flex flex-col gap-2">
        {query.isPending && <Pending>{ko ? "언어 불러오는 중…" : "Loading language…"}</Pending>}
        {query.isError && <Button variant="outline" onClick={() => void query.refetch()}>{ko ? "언어 설정 다시 불러오기" : "Retry loading language"}</Button>}
        {query.data && <fieldset disabled={saving} aria-label={ko ? "Pinky 언어" : "Pinky language"} className="flex flex-col">
          {(["en", "ko"] as const).map(language => <label key={language} lang={language}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm hover:bg-muted focus-within:ring-1 focus-within:ring-ring">
            <input type="radio" name="pinky-language" value={language} checked={query.data === language}
              onChange={() => void select(language)} className="size-4 accent-primary" />
            {language === "ko" ? "한국어" : "English"}
          </label>)}
        </fieldset>}
        {saving && <Pending>{ko ? "저장 중…" : "Saving…"}</Pending>}
        {failed && <Alert variant="destructive">{ko ? "언어를 저장하지 못했어요. 다시 선택해 주세요." : "Couldn’t save the language. Please try again."}</Alert>}
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
