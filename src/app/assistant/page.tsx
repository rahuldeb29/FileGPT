import { Assistant } from "../components/Assistant";
export default function Page() {
  return (
    <main id="main" className="studio assistant-page">
      <div>
        <h1>FileGPT Assistant</h1>
        <p>
          Attach files and say what you want in one request. Steps run in order
          on this device, and you can save the request as a workflow.
        </p>
      </div>
      <Assistant />
    </main>
  );
}
