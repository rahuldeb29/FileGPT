import { Assistant } from "../components/Assistant";
export default function Page() {
  return (
    <main id="main" className="mx-auto max-w-[1600px] px-4 py-8">
      <h1 className="mb-5 text-3xl font-bold tracking-tight">
        FileForge Assistant
      </h1>
      <Assistant />
    </main>
  );
}
