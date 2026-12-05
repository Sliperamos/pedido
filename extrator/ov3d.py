B = {}
def setb(badge, codes):
    for c in codes.split(): B['231' + c] = badge
setb('PLA Básico Duocolor', '010018')
setb('PLA Silk', '010015 010027 010028 010036 010037 010038 010039 010040 010041 010042 010043 010044 010057 010058 010059 010060 010076 010111 010114')
setb('PLA Silk c/ Glitter', '010081 010082 010136 010137 010138 010139 010140 010141 010142')
setb('PLA Silk Duocolor', '010048 010061 010062 010077 010091 010093 010173')
setb('PLA Silk Tricolor', '010063 010078 010064 010092')
setb('PLA Fosforescente', '010034 010035')
setb('PLA Rainbow', '010013')
setb('PLA Silk Rainbow', '010025 010045')
setb('PLA Silk Rainbow Fosforescente', '010065')
setb('PLA Rainbow Fosco', '010103 010104')
setb('PLA Fosco', '010132 010133 010134 010135')
setb('PLA Flex', '010157 010158 010159 010160 010161')
setb('PLA Fibra de Vidro 5%', '010162'); setb('PLA Fibra de Vidro 10%', '010163'); setb('PLA Neon', '010171')
setb('PETG Especial', '020029 020032 020033'); setb('PETG Básico Fosco', '020018 020019'); setb('PETG Rainbow', '020020')
setb('PETG Fosforescente', '020022'); setb('PETG Translúcido', '020006 020007 020008 020030 020036')
setb('PETG 3 kg', '020024 020025'); setb('PETG 5 kg', '020026 020027')
setb('ASA', '060001 060002')
C = dict(x.split('=') for x in '''010018=Vermelho/Dourado 010015=Verde 010027=Azul 010028=Vermelho 010036=Rosa 010037=Branco 010038=Bronze 010039=Prata
010040=Preto 010041=Dourado 010042=Roxo 010043=Fuchsia 010044=Lavanda 010057=Cobre 010058=Azul_Lago 010059=Azul_Tiffany 010060=Azul_Azure
010076=Vermelho_Púrpura 010111=Cobre_Esverdeado 010114=Bronze_Esverdeado 010081=Roxo_com_Glitter 010082=Preto_com_Glitter
010136=Branco_com_Glitter 010137=Amarelo_com_Glitter 010138=Laranja_com_Glitter 010139=Vermelho_com_Glitter 010140=Azul_com_Glitter
010141=Verde_com_Glitter 010142=Marrom_com_Glitter 010048=Roxo/Preto 010061=Laranja/Preto 010062=Azul/Vermelho 010077=Azul/Roxo
010091=Dourado/Roxo 010093=Crystal_Preto/Vermelho 010173=Azul/Verde 010063=Azul/Preto/Roxo 010078=Azul/Roxo/Preto 010064=Azul/Dourado/Roxo
010092=Verde/Roxo/Rosa 010034=Natural/Verde 010035=Natural/Azul 010013=Rainbow 010025=Rainbow 010045=Happy_Rainbow 010065=Natural/Rainbow
010103=Rainbow 010104=Dreamy_Rainbow 010132=Lemon_Meringue 010133=Bleached_Apricot 010134=Winsome_Orchid 010135=White_Jade 010157=Branco
010158=Preto 010159=Azul 010160=Vermelho 010161=Verde 010162=Branco 010163=Branco 010171=Verde 020018=Preto 020019=Branco
020020=Luminous_Rainbow 020022=Roxo 020030=Verde_Neon 020032=Branco_PCV_Indoor 020033=Branco_PCV_Outdoor 020029=Fibra_de_Carbono
020006=Amarelo 020007=Azul 020008=Vermelho 020036=Branco 020024=Preto 020025=Branco 020026=Preto 020027=Branco 010085=Preto_Fosco_cor_Grafite
010086=Roxo 010090=Branco 010094=Preto 010099=Verde_Floresta 010100=Marrom_Terra 010098=Laranja_Nascer_do_Sol 010050=Cor_Deserto
030007=Natural 030013=Prata 030015=Dourado 030014=Marrom 040004=Amarelo 050001=Branco 050002=Preto 060001=Branco 060002=Preto
010176=Lilás 010029=Cinza_Claro 010069=Peacock_Blue 050013=Verde_Limão'''.split())
C = {'231' + k: v.replace('_', ' ') for k, v in C.items()}
MAT = {'231010': 'PLA', '231020': 'PETG', '231030': 'ABS', '231040': 'TPR', '231050': 'TPU', '231060': 'ASA'}
