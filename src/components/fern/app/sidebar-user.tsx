import { requireUser } from "@/server/session";

/** Server component: the signed-in person's avatar and name. Doubles as the layout's auth gate. */
export async function SidebarUser() {
  const user = await requireUser();
  return (
    <>
      <span className="av">
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote Google avatar, tiny, no optimizer needed
          <img src={user.image} alt="" referrerPolicy="no-referrer" width={22} height={22} style={{ width: "100%", height: "100%", borderRadius: "inherit", objectFit: "cover" }} />
        ) : (
          user.name.charAt(0).toUpperCase()
        )}
      </span>
      <span className="lbl">{user.name}</span>
    </>
  );
}
