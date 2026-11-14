import { Pencil, Plus, Trash } from 'lucide-react';
import Link from 'next/link';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { Thumb } from '@/components/admin/catalog/Thumb';
import { PageHeader } from '@/components/admin/ui';
import { ActionButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { catalogDb, listCollections } from '@/lib/admin/catalog/queries';
import { deleteCollection } from '@/lib/admin/catalog/taxonomy-actions';
import { requirePermission } from '@/lib/auth/session';
import { formatDate } from '@/lib/utils';

export const metadata = { title: 'Collections' };

export default async function CollectionsPage() {
  await requirePermission('products');
  const rows = await listCollections();
  const add = (
    <Button asChild variant="brand" size="sm">
      <Link href="/admin/collections/new">
        <Plus aria-hidden="true" />
        Add collection
      </Link>
    </Button>
  );
  return (
    <>
      <PageHeader
        title="Collections"
        description="Hand-picked groups of products across categories, e.g. a season, school uniforms or corporate wear."
        actions={add}
      />
      {catalogDb() ? null : <SetupNotice />}
      {rows.length === 0 ? (
        <EmptyState
          title="No collections yet"
          description="Create a collection and choose which products appear in it, in the order you want."
          action={add}
        />
      ) : (
        <div className="rounded-xl border border-border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14">
                  <span className="sr-only">Image</span>
                </TableHead>
                <TableHead>Name</TableHead>
                <TableHead className="text-right">Products</TableHead>
                <TableHead className="text-right">Order</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Thumb src={row.image} />
                  </TableCell>
                  <TableCell>
                    <Link href={`/admin/collections/${row.id}`} className="font-medium hover:underline">
                      {row.name_en}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-mono">/{row.slug}</span>
                      {row.name_hi ? <span lang="hi"> · {row.name_hi}</span> : null}
                    </p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.product_count}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.sort_order}</TableCell>
                  <TableCell>
                    <Badge variant={row.is_active ? 'success' : 'neutral'}>
                      {row.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatDate(row.updated_at, 'en', 'medium')}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button asChild variant="ghost" size="icon-sm">
                        <Link href={`/admin/collections/${row.id}`} aria-label={`Edit ${row.name_en}`}>
                          <Pencil aria-hidden="true" />
                        </Link>
                      </Button>
                      <ActionButton
                        variant="ghost"
                        size="icon-sm"
                        action={deleteCollection.bind(null, row.id)}
                        confirm={`Delete the collection “${row.name_en}”? The products themselves are not deleted.`}
                        aria-label={`Delete ${row.name_en}`}
                      >
                        <Trash aria-hidden="true" />
                      </ActionButton>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
