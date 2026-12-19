import { Assistant } from "../components/Assistant";
export default function Page() {
  return (
    <main id="main" className="assistant-page mx-auto max-w-[1600px] px-4 py-6">
      <h1 className="mb-5 text-center text-3xl font-semibold tracking-tight">
        FileGPT Assistant
      </h1>
      <Assistant />
    </main>
  );
}
