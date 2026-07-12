import { EditorApp } from "@/components/editor/EditorApp";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";

export default function Home() {
  return (
    <ProjectStoreProvider>
      <EditorApp />
    </ProjectStoreProvider>
  );
}
