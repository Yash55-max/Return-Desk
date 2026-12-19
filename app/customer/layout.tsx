export default function CustomerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="w-full">
      {children}
    </main>
  );
}
