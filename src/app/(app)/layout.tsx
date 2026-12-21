import Link from "next/link";
import { after } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_LABELS, can, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { maybeAutoSync } from "@/lib/autosync";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // механіку — лише підбір і свій профіль
  if (user.role === "mechanic") {
    const path = (await headers()).get("x-path") ?? "";
    if (!/^\/(find|settings)(\/|$)/.test(path)) redirect("/find");
  }
  // Постійний обмін із SalesDrive: після відповіді сторінки перевіряємо, чи не час оновити дані
  after(() => maybeAutoSync());
  const pendingSites = await db.deletedProductSite.count({ where: { status: "todo" } });
  const draftCount = can(user, "products.edit") ? await db.product.count({ where: { draft: true, deletedAt: null } }) : 0;

  return (
    <div className="shell">
      <nav className="side no-print">
        <div className="brand">📦 Склад</div>
        {can(user, "fitment.view") && (
          <Link href="/find" style={{ fontWeight: 600 }}>
            🔎 Підбір запчастини
          </Link>
        )}
        {user.role === "mechanic" ? null : <>
        <Link href="/">Сьогодні</Link>
        {can(user, "reports") && <Link href="/insights">Поради</Link>}
        <Link href="/warehouse">Склад і комірки</Link>
        <Link href="/products">Товари</Link>
        {can(user, "products.edit") && (
          <Link href="/products/drafts">
            Чернетки товарів {draftCount > 0 && <span className="badge warn">{draftCount}</span>}
          </Link>
        )}
        {can(user, "products.edit") && <Link href="/categories">Категорії</Link>}
        {can(user, "products.edit") && <Link href="/products/kits">Комплекти (картки)</Link>}
        {can(user, "fitment.view") && <Link href="/fitment">Моделі й сумісність</Link>}
        {can(user, "products.edit") && <Link href="/products/fill">Заповнення даних</Link>}
        {can(user, "products.edit") && <Link href="/products/bulk-params">Характеристики масово</Link>}
        {can(user, "products.edit") && <Link href="/products/dupes">Однакові назви</Link>}
        {can(user, "products.edit") && <Link href="/products/cards">Генератор карток (назви й описи)</Link>}
        {can(user, "products.edit") && <Link href="/products/std-names">Стандарт назв: зірки й ланцюги</Link>}
        {can(user, "products.edit") && <Link href="/products/valves">Клапани: розміри й назви</Link>}
        {can(user, "products.edit") && <Link href="/products/quality">Якість карток</Link>}
        {can(user, "products.edit") && can(user, "costs") && <Link href="/products/repricing">Переоцінка</Link>}
        {can(user, "products.edit") && <Link href="/products/reorder">Що дозамовити</Link>}
        {can(user, "receipts") && <Link href="/receipts">Прихід товару</Link>}
        {can(user, "costs") && <Link href="/suppliers">Постачальники й курс</Link>}
        {can(user, "writeoffs") && <Link href="/writeoffs">Списання</Link>}
        {can(user, "picking") && <Link href="/picking">Збирання замовлень</Link>}
        {can(user, "packing") && <Link href="/picking/pack">Пакування</Link>}
        {can(user, "picking") && <Link href="/messages">Повідомлення клієнту</Link>}
        {can(user, "inventory") && <Link href="/inventory">Інвентаризація</Link>}
        {can(user, "labels") && <Link href="/products?print=1">Друк цінників</Link>}
        {can(user, "products.edit") && <Link href="/products/codes">Штрихкоди й артикули</Link>}
        {can(user, "products.edit") && (
          <Link href="/products/deleted">
            Видалені товари{" "}
            {pendingSites > 0 && (
              <span className="badge warn" title="Треба прибрати на сайтах">
                {pendingSites}
              </span>
            )}
          </Link>
        )}
        {can(user, "reports") && <Link href="/reports/sales">Звіт: продажі</Link>}
        {can(user, "reports") && <Link href="/reports">Звіт: приходи</Link>}
        {can(user, "reports") && <Link href="/reports/expenses">Гроші за місяць</Link>}
        {can(user, "reports") && <Link href="/reports/channels">Канали й реклама</Link>}
        {can(user, "reports") && <Link href="/reports/abc">ABC-аналіз</Link>}
        {can(user, "reports") && can(user, "costs") && <Link href="/reports/import">Кандидати на імпорт</Link>}
        {can(user, "reports") && <Link href="/reports/site">Сайт і реклама (Google)</Link>}
        {can(user, "reports") && <Link href="/reports/site-diff">Звірка зі сайтом</Link>}
        </>}
        <Link href="/settings">{can(user, "settings") ? "Налаштування" : "Мій профіль"}</Link>
        <div className="bottom">
          <div>{user.name}</div>
          <div className="small" style={{ opacity: 0.7 }}>
            {ROLE_LABELS[user.role] ?? user.role}
          </div>
          <form action={logout}>
            <button className="btn sm" style={{ marginTop: 6 }}>
              Вийти
            </button>
          </form>
        </div>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
