export interface VfsFileNode {
  type: 'file';
  perms: string;         // e.g. '0644', '0000'
  owner: string;
  immutable: boolean;    // prevents rm/overwrite soft-locks on evidence
  allowChmod?: boolean;  // allows chmod on permission puzzles
  data: Uint8Array;
  modifiedAt: string;
}

export interface VfsDirNode {
  type: 'dir';
  perms: string;
  owner: string;
}

export type VfsNode = VfsFileNode | VfsDirNode;
export type VfsMap = Record<string, VfsNode>;
