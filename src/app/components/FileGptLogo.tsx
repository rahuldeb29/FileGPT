import Image from "next/image";

export function FileGptLogo({
  width,
  className,
}: {
  width: number;
  className: string;
}) {
  return (
    <span className={`block ${className}`}>
      {["light", "dark"].map((theme) => (
        <Image
          key={theme}
          src={
            theme === "light" ? "/filegpt-logo.webp" : "/filegpt-logo-dark.webp"
          }
          alt="FileGPT"
          width={1190}
          height={382}
          sizes={width + "px"}
          className={
            theme === "light"
              ? "h-auto w-full dark:hidden"
              : "hidden h-auto w-full dark:block"
          }
        />
      ))}
    </span>
  );
}
