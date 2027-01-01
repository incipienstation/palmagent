import { useRef, useState } from "react";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Example, Flag } from "./Example";
import { EditSheet } from "@/shared/ui/patterns/DiscardChanges";
import { EditField, EditForm, FormActions } from "@/shared/ui/patterns/EditForm";
import { ActionFeedback } from "@/shared/ui/patterns/Feedback";

export function EditExample() {
  const [name, edit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [saved, setSaved] = useState(false);
  const [simulate, setSimulate] = useState(false);
  async function save() {
    setBusy(true);
    fail("");
    await new Promise(resolve => setTimeout(resolve, 900));
    if (simulate) {
      fail("Couldn’t save. Try again.");
      setSimulate(false);
    } else setSaved(true);
    setBusy(false);
  }
  return <Example title="Edit form" usage="Submit an empty name, then correct it. Try a failed save and retry with the same draft."
    controls={<Flag label="Fail next save" value={simulate} change={setSimulate} />}
    code={'<EditForm errors={{ name: issue }} busy={pending} onSubmit={save}>\n  <EditField id="name" label="Name"><Input /></EditField>\n  <FormActions action="Save" />\n</EditForm>'}
    properties={{ errors: "Map control IDs to messages. Submit focuses the first invalid field.", busy: "Block duplicate saves.", onSubmit: "Use the same validated action for the button and Enter." }}>
    <EditForm className="grid gap-3" busy={busy} disabled={saved} onSubmit={save}
      errors={{ name: name.trim() ? undefined : "Enter a name." }}>
      <EditField id="name" label="Name">
        <Input value={name} onChange={e => { edit(e.target.value); fail(""); setSaved(false); }} />
      </EditField>
      <ActionFeedback pending={busy} error={error} success={saved && "Saved in this preview"} />
      <FormActions action="Save" />
    </EditForm>
  </Example>;
}

export function ActionsExample() {
  const [branch, setBranch] = useState("main");
  const [saved, save] = useState(branch);
  return <Example title="Form actions" usage="Change the base branch. Saving becomes available when the value is different."
    code={'<EditField id="branch" label="Base branch"\n  action={<FormActions inline action="Save" label="Save base branch" />}>\n  <Input />\n</EditField>'}
    properties={{ inline: "Use a compact secondary button next to one field.", label: "Distinguish repeated actions by their accessible name.", cancel: "Provide the dismiss control in a sheet footer." }}>
    <EditForm onSubmit={() => save(branch.trim())} disabled={!branch.trim() || saved === branch.trim()}>
      <EditField id="branch" label="Base branch" action={<FormActions inline action="Save" label="Save base branch" />}>
        <Input value={branch} onChange={event => setBranch(event.target.value)} />
      </EditField>
    </EditForm>
    <output className="text-sm wrap-anywhere text-muted-foreground">Current branch · {saved}</output>
  </Example>;
}

export function DiscardExample() {
  const [name, save] = useState("Design team");
  const [draft, edit] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dirty = draft !== null && draft.trim() !== name;
  return <Example title="Discard changes" usage="Edit the account name, then cancel. Unchanged values close immediately."
    code={'<EditSheet dirty={changed} input={input} returnFocus={trigger}\n  title="Edit account" action="Save" onSubmit={save} onCancel={close}>\n  {fields}\n</EditSheet>'}
    properties={{ dirty: "Confirm only when closing would lose changes.", input: "Focus this field on open. Keep editing returns to the last field.", returnFocus: "Return to the trigger after saving or discarding." }}>
    <output className="wrap-anywhere">{name}</output>
    <Button ref={trigger} variant="outline" onClick={() => edit(name)}>Edit account</Button>
    {draft !== null && <EditSheet title="Edit account" action="Save" input={input} returnFocus={trigger}
      dirty={dirty} disabled={!dirty} onCancel={() => edit(null)} onSubmit={() => { save(draft.trim()); edit(null); }}
      errors={{ account: draft.trim() ? undefined : "Enter an account name." }}>
      <EditField id="account" label="Account name"><Input ref={input} value={draft} onChange={event => edit(event.target.value)} /></EditField>
    </EditSheet>}
  </Example>;
}
