import { PageHeader } from '@/components/ui';
import { isAiConfigured } from '@/lib/ai/gemini';
import { isEbayConfigured } from '@/lib/ebay/config';
import { NewItemFlow } from './new-item-flow';

export const dynamic = 'force-dynamic';

export default function NewItemPage() {
  return (
    <div className="animate-in mx-auto max-w-4xl">
      <PageHeader
        title="New item"
        subtitle="Photograph it, let Gemini draft the listing, check the comps, then price it."
      />
      <NewItemFlow aiConfigured={isAiConfigured()} researchConfigured={isEbayConfigured()} />
    </div>
  );
}
