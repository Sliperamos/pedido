/**
 * Pedido Masterprint — salva no Google Drive os PDFs de pedido que chegam por e-mail.
 *
 * Como instalar (uma vez):
 *  1. Abra https://script.google.com → Novo projeto → apague o que tiver e cole este arquivo inteiro.
 *  2. Ajuste REMETENTE abaixo (o e-mail de quem manda o pedido).
 *  3. Escolha a função "instalar" no menu de cima e clique em Executar. Autorize o acesso ao Gmail e ao Drive.
 *     Pronto: a cada hora ele procura e-mails novos e salva os PDFs na pasta PASTA.
 *  4. Para puxar os pedidos antigos de uma vez, rode também a função "buscarAgora".
 */
const REMETENTE = 'COLOQUE_AQUI_O_EMAIL_DO_VENDEDOR';   // ex.: 'lucas@exemplo.com.br' — dá pra pôr mais de um: 'a@x.com OR b@y.com'
const PASTA = 'Pedidos Masterprint';                      // mesma pasta que o site lê
const MARCADOR = 'Masterprint/salvo';                     // etiqueta posta nos e-mails já processados
const DIAS = 365;                                         // até quantos dias para trás procurar

function buscarAgora() {
  const pasta = pegarPasta_();
  const etiqueta = GmailApp.getUserLabelByName(MARCADOR) || GmailApp.createLabel(MARCADOR);
  const jaTem = {};
  const arquivos = pasta.getFiles();
  while (arquivos.hasNext()) jaTem[arquivos.next().getName()] = true;

  const busca = `from:(${REMETENTE}) has:attachment filename:pdf newer_than:${DIAS}d -label:${MARCADOR.replace('/', '-')}`;
  const conversas = GmailApp.search(busca, 0, 100);
  let salvos = 0;
  conversas.forEach(conversa => {
    conversa.getMessages().forEach(msg => {
      const data = Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), 'yyyy-MM-dd HHmm');
      msg.getAttachments({includeInlineImages: false}).forEach(anexo => {
        if (!/\.pdf$/i.test(anexo.getName()) && anexo.getContentType() !== 'application/pdf') return;
        const nome = `${data} - ${anexo.getName()}`;
        if (jaTem[nome]) return;
        pasta.createFile(anexo.copyBlob().setName(nome));
        jaTem[nome] = true;
        salvos++;
      });
    });
    conversa.addLabel(etiqueta);
  });
  Logger.log(`${conversas.length} e-mail(s) verificados, ${salvos} PDF(s) salvos em "${PASTA}".`);
}

function instalar() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('buscarAgora').timeBased().everyHours(1).create();
  buscarAgora();
  Logger.log('Instalado: vai verificar o Gmail a cada hora.');
}

function pegarPasta_() {
  const it = DriveApp.getFoldersByName(PASTA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PASTA);
}
