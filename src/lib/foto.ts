import { api, mensagemDeErro } from './api';
import { recarregarPessoas } from './store';
import { toast } from './toast';

// Prepara a foto de perfil no navegador: recorta o centro em quadrado e reduz para 320×320 JPEG.
// Assim o envio fica pequeno (dezenas de KB) e o servidor só guarda o que precisa.

const LADO = 320;
const LIMITE_BYTES = 130 * 1024;

function lerComoDataUrl(arquivo: File): Promise<string> {
  return new Promise((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result));
    leitor.onerror = () => falha(new Error('Não deu para ler o arquivo.'));
    leitor.readAsDataURL(arquivo);
  });
}

function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => falha(new Error('Formato não aceito. Use uma foto JPG, PNG ou WebP.'));
    img.src = src;
  });
}

const bytesDe = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

export async function prepararFoto(arquivo: File): Promise<string> {
  if (!arquivo.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem.');
  if (arquivo.size > 15 * 1024 * 1024) throw new Error('Imagem grande demais (máximo 15 MB).');
  const img = await carregarImagem(await lerComoDataUrl(arquivo));

  const lado = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - lado) / 2;
  const sy = (img.naturalHeight - lado) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = LADO;
  canvas.height = LADO;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Seu navegador não conseguiu preparar a foto.');
  ctx.fillStyle = '#ffffff'; // PNG com fundo transparente vira fundo branco no JPEG
  ctx.fillRect(0, 0, LADO, LADO);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, lado, lado, 0, 0, LADO, LADO);

  for (const qualidade of [0.88, 0.8, 0.7, 0.6, 0.5]) {
    const url = canvas.toDataURL('image/jpeg', qualidade);
    if (bytesDe(url) <= LIMITE_BYTES) return url;
  }
  throw new Error('Não deu para reduzir essa foto. Tente outra imagem.');
}

// ─── Trocar e remover a própria foto (usado no Meu perfil e na barra lateral) ───

export async function trocarMinhaFoto(arquivo: File | undefined): Promise<void> {
  if (!arquivo) return;
  try {
    await api.put('/api/eu/foto', { imagem: await prepararFoto(arquivo) });
    await recarregarPessoas();
    toast.ok('Foto atualizada');
  } catch (e) {
    toast.erro(mensagemDeErro(e));
  }
}

export async function removerMinhaFoto(): Promise<void> {
  try {
    await api.delete('/api/eu/foto');
    await recarregarPessoas();
    toast.ok('Foto removida');
  } catch (e) {
    toast.erro(mensagemDeErro(e));
  }
}
