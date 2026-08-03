import type { ReplayMatch, ReplayMatchSource } from '../types/replay';

export interface ReferencedFilesInfo {
  fileCount: number;
  files: string[];
  folders: string[];
  searchText: string;
}

export interface ReferencedFileGroup {
  folder: string;
  files: string[];
}

export function getReferencedFilesInfo(match: ReplayMatch): ReferencedFilesInfo {
  const files = [...(match.source?.files ?? [])];
  const folders = [...(match.source?.folders ?? [])];
  const searchParts = files.length > 0 ? files : folders.length > 0 ? folders : match.date ? [match.date] : [];

  return {
    fileCount: match.source?.fileCount ?? match.players.length,
    files,
    folders,
    searchText: searchParts.join(' '),
  };
}

export function groupReferencedFiles(
  files: string[],
  folders: string[] = [],
): { groups: ReferencedFileGroup[]; hasFileNames: boolean } {
  if (files.length > 0) {
    const groups = new Map<string, string[]>();

    for (const path of files) {
      const normalizedPath = path.replace(/\\/g, '/');
      const slashIndex = normalizedPath.lastIndexOf('/');
      const folder = slashIndex >= 0 ? normalizedPath.slice(0, slashIndex) : '(root)';
      const fileName = slashIndex >= 0 ? normalizedPath.slice(slashIndex + 1) : normalizedPath;
      const bucket = groups.get(folder) ?? [];
      bucket.push(fileName);
      groups.set(folder, bucket);
    }

    return {
      hasFileNames: true,
      groups: [...groups.entries()]
        .map(([folder, names]) => ({
          folder,
          files: [...names].sort((left, right) => left.localeCompare(right)),
        }))
        .sort((left, right) => left.folder.localeCompare(right.folder)),
    };
  }

  return {
    hasFileNames: false,
    groups: folders
      .slice()
      .sort((left, right) => left.localeCompare(right))
      .map((folder) => ({
        folder,
        files: [],
      })),
  };
}

export function getReferencedFileCount(source: ReplayMatchSource | undefined, fallbackCount: number): number {
  return source?.fileCount ?? fallbackCount;
}
