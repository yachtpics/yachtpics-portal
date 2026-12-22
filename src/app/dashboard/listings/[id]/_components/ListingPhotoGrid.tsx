"use client";

import { hasAccess } from "@/lib/subscriptionAccess";
import { PhotoGrid, type PhotoGridProps } from "@/components/listing-photos";
import type { LoadedListing } from "./useBrokerListing";

/** The shared photo grid, wired to this listing. `view` passes layout-only grid options. */
export default function ListingPhotoGrid({ m, view }: { m: LoadedListing; view?: Pick<PhotoGridProps, "calm" | "only"> }) {
  const { photos, thumbs, photoState, photoActions, heroPhotoId, downloads, accessStatus, setLightboxIndex, requireDownloadLicense, requireRights } = m;
  return (
    <PhotoGrid
      variant="broker"
      photos={photos}
      thumbs={thumbs}
      originals={photoState.originals}
      missingIds={photoState.missingIds}
      selectedIds={photoActions.selectedIds}
      selectMode={photoActions.selectMode}
      heroPhotoId={heroPhotoId}
      customCategories={photoState.customCategories}
      deletingIds={photoActions.deletingIds}
      replacing={photoActions.replacing}
      replaceFailed={photoActions.replaceFailed}
      downloadBusy={downloads.downloading}
      downloadTitle={downloads.downloadTitle}
      canReplace={hasAccess(accessStatus)}
      onOpen={setLightboxIndex}
      onToggleSelect={photoActions.toggleSelect}
      onSetHero={photoActions.setHero}
      onDownload={(photo) => requireDownloadLicense(() => downloads.downloadPhotos([photo]))}
      onToggleVisibility={(photo) => photoActions.toggleVisibility(photo.id, photo.is_visible)}
      onUpdateCategory={(photoId, cat) => { photoActions.updateCategory(photoId, cat); }}
      onSaveCategory={photoState.saveCustomCategory}
      onDelete={(photo) => photoActions.deletePhoto(photo.id, photo.storage_path)}
      onReplace={(photoId) => requireRights(() => photoActions.startReplace(photoId))}
      onDragEnd={photoActions.handleDragEnd}
      {...view}
    />
  );
}
