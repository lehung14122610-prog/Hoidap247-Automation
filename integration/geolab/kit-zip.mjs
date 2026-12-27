// Deliberately small ZIP writer for a closed, bounded set of UTF-8 project files.
// Store (method 0), DOS 1980-01-01 and no metadata make bytes independent of clock,
// OS, zlib compression level and directory order. No archive import or extraction.
import { crc32 } from 'node:zlib';
import { safeMember } from './kit-integrity.mjs';

export function pack(files, prefix) {
    safeMember(prefix);
    if (prefix.includes('/') || !files.size || files.size > 192) throw Error('Số tệp ZIP không hợp lệ.');
    const parts = [], directory = [], seen = new Set();
    let offset = 0, size = 0;
    for (const path of [...files.keys()].sort()) {
        safeMember(path);
        const key = path.toLowerCase();
        if (seen.has(key)) throw Error('Trùng đường dẫn Windows.');
        seen.add(key);
        const data = files.get(path);
        if (!Buffer.isBuffer(data) || offset + data.length > 10 * 1024 * 1024) throw Error('ZIP quá lớn.');
        const file = Buffer.from(prefix + '/' + path);
        const head = Buffer.alloc(30);
        head.writeUInt32LE(0x04034b50);
        head.writeUInt16LE(20, 4);
        head.writeUInt16LE(0x0800, 6);
        head.writeUInt16LE(33, 12);
        head.writeUInt32LE(crc32(data), 14);
        head.writeUInt32LE(data.length, 18);
        head.writeUInt32LE(data.length, 22);
        head.writeUInt16LE(file.length, 26);
        const ref = Buffer.alloc(46);
        ref.writeUInt32LE(0x02014b50);
        ref.writeUInt16LE(20, 4);
        head.copy(ref, 6, 4, 30);
        ref.writeUInt32LE(offset, 42);
        parts.push(head, file, data);
        directory.push(ref, file);
        offset += head.length + file.length + data.length;
        size += ref.length + file.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(files.size, 8);
    end.writeUInt16LE(files.size, 10);
    end.writeUInt32LE(size, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, ...directory, end]);
}
