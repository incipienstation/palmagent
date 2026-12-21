import type { Meta, StoryObj } from "@storybook/react-vite";
import { CollectionExample, ConversationExample, DetailExample, NewTaskExample, PinkyScreenExample, WorkspaceExample } from "./ScreenExamples";

const meta = { title: "PDS/Screens", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Workspace: Story = { render: () => <WorkspaceExample /> };
export const Collection: Story = { render: () => <CollectionExample /> };
export const Detail: Story = { render: () => <DetailExample /> };
export const NewTask: Story = { name: "NewTask", render: () => <NewTaskExample /> };
export const Conversation: Story = { render: () => <ConversationExample /> };
export const Pinky: Story = { render: () => <PinkyScreenExample /> };
