export class MemoryFile {
  readonly kind = 'file'
  bytes: BlobPart[] = []
  writeError?: DOMException

  constructor(readonly name: string) {}

  async isSameEntry(other: unknown) { return this === other }
  async getFile() { return new File(this.bytes, this.name, { lastModified: 10 }) }

  async createWritable() {
    const staged: BlobPart[] = []
    return new WritableStream<BlobPart>({
      write: (chunk) => { staged.push(chunk) },
      close: () => {
        if (this.writeError) throw this.writeError
        this.bytes = staged
      }
    })
  }
}

export class MemoryDirectory {
  readonly kind = 'directory'
  readonly children = new Map<string, MemoryDirectory | MemoryFile>()
  permission: 'granted' | 'denied' = 'granted'

  constructor(readonly name: string) {}

  async isSameEntry(other: unknown) { return this === other }
  async queryPermission() { return this.permission }
  async* entries() { yield* this.children.entries() }

  async resolve(other: MemoryDirectory | MemoryFile): Promise<string[] | null> {
    if (this === other) return []
    for (const [name, child] of this.children) {
      if (child === other) return [name]
      if (child instanceof MemoryDirectory) {
        const found = await child.resolve(other)
        if (found) return [name, ...found]
      }
    }
    return null
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const child = this.children.get(name)
    if (child instanceof MemoryDirectory) throw new DOMException(name, 'TypeMismatchError')
    if (child) return child
    if (!options?.create) throw new DOMException(name, 'NotFoundError')
    const file = new MemoryFile(name)
    this.children.set(name, file)
    return file
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const child = this.children.get(name)
    if (child instanceof MemoryFile) throw new DOMException(name, 'TypeMismatchError')
    if (child) return child
    if (!options?.create) throw new DOMException(name, 'NotFoundError')
    const folder = new MemoryDirectory(name)
    this.children.set(name, folder)
    return folder
  }

  async removeEntry(name: string) {
    if (!this.children.delete(name)) throw new DOMException(name, 'NotFoundError')
  }
}
