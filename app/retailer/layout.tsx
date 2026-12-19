export default function RetailerLayout({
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
