/** One narrow column for everything about an account. */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-8 px-5 py-12 sm:py-20">{children}</main>
  );
}
