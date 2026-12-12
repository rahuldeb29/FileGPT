import { useState } from "react";
export function PdfPasswords({ encrypt }: { encrypt: boolean }) {
  const [show, setShow] = useState(false);
  const [strength, setStrength] = useState(0);
  function field(name: string, label: string, required = true) {
    return (
      <label className="block text-sm font-medium">
        {label}
        <input
          className="mt-1 block w-full rounded-lg border border-line bg-paper p-3"
          name={name}
          required={required}
          type={show ? "text" : "password"}
          autoComplete="off"
          onChange={
            name === "password"
              ? (e) => {
                  const s = e.target.value;
                  setStrength(s.length < 8 ? 0 : s.length < 14 ? 1 : 2);
                }
              : undefined
          }
        />
      </label>
    );
  }
  return (
    <div className="grid gap-3">
      {field("password", "Password")}
      {encrypt && (
        <>
          <span className="text-sm text-muted">
            Length-based strength estimate ·{" "}
            {["Weak", "Fair", "Strong"][strength]}
          </span>
          {field("confirm", "Confirm password")}
        </>
      )}
      <label>
        <input
          type="checkbox"
          checked={show}
          onChange={(e) => setShow(e.target.checked)}
        />{" "}
        Show passwords
      </label>
      {encrypt && (
        <details>
          <summary className="cursor-pointer font-medium">
            Advanced permissions
          </summary>
          <div className="mt-3 grid gap-3">
            {field("owner", "Owner password (optional)", false)}
            {[
              ["print", "Allow printing"],
              ["copy", "Allow copying"],
              ["modify", "Allow changes"],
            ].map(([name, label]) => (
              <label key={name}>
                <input name={name} type="checkbox" defaultChecked /> {label}
              </label>
            ))}
            <p className="text-sm text-muted">
              A random owner password is generated if left blank. Some readers
              ignore these restrictions.
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
