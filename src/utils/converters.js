import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import imageCompression from 'browser-image-compression';
import { PDFDocument } from 'pdf-lib';
import { saveAs } from 'file-saver';

// Clase base para conversión de archivos
export class FileConverter {
  static async convertFile(file, targetFormat, options = {}) {
    const fileType = this.getFileType(file.type);
    
    switch (fileType) {
      case 'audio':
        return await AudioConverter.convert(file, targetFormat, options);
      case 'video':
        return await VideoConverter.convert(file, targetFormat, options);
      case 'image':
        return await ImageConverter.convert(file, targetFormat, options);
      case 'document':
        return await DocumentConverter.convert(file, targetFormat, options);
      default:
        throw new Error('Tipo de archivo no soportado');
    }
  }

  static getFileType(mimeType) {
    if (mimeType.startsWith('audio/')) return 'audio';
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.includes('pdf') || mimeType.includes('document')) return 'document';
    return 'other';
  }

  static getMimeType(format) {
    const mimeTypes = {
      // Audio
      'mp3': 'audio/mpeg',
      'wav': 'audio/wav',
      'ogg': 'audio/ogg',
      'flac': 'audio/flac',
      'aac': 'audio/aac',
      'm4a': 'audio/mp4',
      
      // Video
      'mp4': 'video/mp4',
      'avi': 'video/x-msvideo',
      'mov': 'video/quicktime',
      'mkv': 'video/x-matroska',
      'webm': 'video/webm',
      
      // Imágenes
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'webp': 'image/webp',
      'svg': 'image/svg+xml',
      'bmp': 'image/bmp',
      'gif': 'image/gif',
      
      // Documentos
      'pdf': 'application/pdf',
      'txt': 'text/plain'
    };
    
    return mimeTypes[format.toLowerCase()] || 'application/octet-stream';
  }

  static generateOutputName(originalName, targetFormat) {
    const baseName = originalName.replace(/\.[^/.]+$/, "");
    return `${baseName}.${targetFormat}`;
  }

  static downloadFile(blob, fileName) {
    saveAs(blob, fileName);
  }
}

// Conversor de Audio usando FFmpeg
export class AudioConverter {
  static ffmpeg = null;

  static async getFFmpeg() {
    if (!this.ffmpeg) {
      this.ffmpeg = new FFmpeg();
      await this.ffmpeg.load();
    }
    return this.ffmpeg;
  }

  static async convert(audioFile, targetFormat, options = {}) {
    const ffmpeg = await this.getFFmpeg();
    const inputName = 'input.' + this.getFileExtension(audioFile.name);
    const outputName = 'output.' + targetFormat;

    // Escribir archivo de entrada
    await ffmpeg.writeFile(inputName, await fetchFile(audioFile));

    // Construir comando
    const command = [
      '-i', inputName,
      ...this.buildAudioOptions(options),
      outputName
    ];

    // Ejecutar conversión
    await ffmpeg.exec(command);

    // Leer archivo de salida
    const data = await ffmpeg.readFile(outputName);
    
    // Limpiar
    await ffmpeg.deleteFile(inputName);
    await ffmpeg.deleteFile(outputName);

    const blob = new Blob([data.buffer], { type: FileConverter.getMimeType(targetFormat) });
    
    return {
      originalFile: audioFile,
      convertedBlob: blob,
      fileName: FileConverter.generateOutputName(audioFile.name, targetFormat)
    };
  }

  static buildAudioOptions(options) {
    const args = [];
    
    // Bitrate
    if (options.bitrate) {
      args.push('-b:a', options.bitrate);
    } else if (options.quality) {
      const bitrates = { high: '320k', medium: '192k', low: '128k' };
      args.push('-b:a', bitrates[options.quality] || '192k');
    }
    
    // Recortar
    if (options.startTime || options.duration) {
      if (options.startTime) {
        args.push('-ss', options.startTime.toString());
      }
      if (options.duration) {
        args.push('-t', options.duration.toString());
      }
    }

    // Canal de audio
    if (options.channels) {
      args.push('-ac', options.channels.toString());
    }

    return args;
  }

  static getFileExtension(filename) {
    return filename.split('.').pop().toLowerCase();
  }
}

// Conversor de Imágenes
export class ImageConverter {
  static async convert(imageFile, targetFormat, options = {}) {
    if (targetFormat === 'svg') {
      throw new Error('La conversión a SVG no está soportada');
    }

    const compressionOptions = {
      maxSizeMB: options.maxSizeMB || 1,
      maxWidthOrHeight: options.maxWidthOrHeight || 1920,
      useWebWorker: true,
      fileType: targetFormat.toUpperCase(),
      initialQuality: options.quality || 0.8
    };

    try {
      const compressedBlob = await imageCompression(imageFile, compressionOptions);
      
      return {
        originalFile: imageFile,
        convertedBlob: compressedBlob,
        fileName: FileConverter.generateOutputName(imageFile.name, targetFormat)
      };
    } catch (error) {
      // Fallback usando Canvas API
      return await this.convertWithCanvas(imageFile, targetFormat, options);
    }
  }

  static async convertWithCanvas(imageFile, targetFormat, options = {}) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      img.onload = () => {
        canvas.width = options.width || img.width;
        canvas.height = options.height || img.height;
        
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        
        canvas.toBlob((blob) => {
          if (blob) {
            resolve({
              originalFile: imageFile,
              convertedBlob: blob,
              fileName: FileConverter.generateOutputName(imageFile.name, targetFormat)
            });
          } else {
            reject(new Error('Error en la conversión de imagen'));
          }
        }, FileConverter.getMimeType(targetFormat), options.quality || 0.8);
      };

      img.onerror = () => reject(new Error('Error al cargar la imagen'));
      img.src = URL.createObjectURL(imageFile);
    });
  }
}

// Conversor de Documentos (PDF básico)
export class DocumentConverter {
  static async convert(documentFile, targetFormat, options = {}) {
    if (targetFormat !== 'pdf' && targetFormat !== 'txt') {
      throw new Error(`Conversión a ${targetFormat} no soportada`);
    }

    if (targetFormat === 'pdf') {
      return await this.convertToPdf(documentFile, options);
    } else if (targetFormat === 'txt') {
      return await this.convertToTxt(documentFile, options);
    }
  }

  static async convertToPdf(documentFile, options) {
    // Crear un PDF básico con el contenido del archivo
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage();
    
    // Aquí podrías agregar lógica para leer diferentes tipos de documentos
    const text = `Contenido convertido de: ${documentFile.name}\n\nArchivo convertido usando SoMoS Converter`;
    page.drawText(text, {
      x: 50,
      y: page.getHeight() - 100,
      size: 12,
    });

    const pdfBytes = await pdfDoc.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });

    return {
      originalFile: documentFile,
      convertedBlob: blob,
      fileName: FileConverter.generateOutputName(documentFile.name, 'pdf')
    };
  }

  static async convertToTxt(documentFile, options) {
    // Conversión básica a texto
    const text = `Nombre del archivo: ${documentFile.name}\nTipo: ${documentFile.type}\nTamaño: ${documentFile.size} bytes\n\nContenido convertido usando SoMoS Converter`;
    const blob = new Blob([text], { type: 'text/plain' });

    return {
      originalFile: documentFile,
      convertedBlob: blob,
      fileName: FileConverter.generateOutputName(documentFile.name, 'txt')
    };
  }
}

// Conversor de Video (usando FFmpeg)
export class VideoConverter {
  static ffmpeg = null;

  static async getFFmpeg() {
    if (!this.ffmpeg) {
      this.ffmpeg = new FFmpeg();
      await this.ffmpeg.load();
    }
    return this.ffmpeg;
  }

  static async convert(videoFile, targetFormat, options = {}) {
    const ffmpeg = await this.getFFmpeg();
    const inputName = 'input.' + this.getFileExtension(videoFile.name);
    const outputName = 'output.' + targetFormat;

    await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

    const command = [
      '-i', inputName,
      ...this.buildVideoOptions(options),
      outputName
    ];

    await ffmpeg.exec(command);

    const data = await ffmpeg.readFile(outputName);
    
    await ffmpeg.deleteFile(inputName);
    await ffmpeg.deleteFile(outputName);

    const blob = new Blob([data.buffer], { type: FileConverter.getMimeType(targetFormat) });
    
    return {
      originalFile: videoFile,
      convertedBlob: blob,
      fileName: FileConverter.generateOutputName(videoFile.name, targetFormat)
    };
  }

  static buildVideoOptions(options) {
    const args = [];
    
    // Resolución
    if (options.resolution) {
      args.push('-s', options.resolution);
    }
    
    // Bitrate de video
    if (options.videoBitrate) {
      args.push('-b:v', options.videoBitrate);
    }
    
    // Bitrate de audio
    if (options.audioBitrate) {
      args.push('-b:a', options.audioBitrate);
    }
    
    // Recortar
    if (options.startTime || options.duration) {
      if (options.startTime) {
        args.push('-ss', options.startTime.toString());
      }
      if (options.duration) {
        args.push('-t', options.duration.toString());
      }
    }

    // FPS
    if (options.fps) {
      args.push('-r', options.fps.toString());
    }

    return args;
  }

  static getFileExtension(filename) {
    return filename.split('.').pop().toLowerCase();
  }
}