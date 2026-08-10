# Territory Mapper AI

Quero criar uma aplicação web chamada Territory AI.

O objetivo é permitir que o usuário desenhe no mapa um território principal (por exemplo, o território completo de uma congregação, bairro ou região) e, em seguida, gerar automaticamente subdivisões internas desse território.

O MVP deve funcionar da seguinte forma:

 O usuário pesquisa uma cidade ou endereço.

 O mapa abre centralizado na localização pesquisada.

 O usuário pode navegar livremente pelo mapa.

 O usuário desenha um polígono delimitando a área principal que deseja dividir.

 Após finalizar o desenho, aparece um botão "Gerar Territórios".

 O usuário informa quantos territórios deseja gerar (ex.: 15, 20, 30).

 O sistema divide apenas a área desenhada em territórios menores.

 Cada território recebe automaticamente:

 uma cor diferente;

 um número sequencial (1, 2, 3...).

 As subdivisões devem permanecer completamente dentro do polígono desenhado pelo usuário.

 O usuário pode selecionar qualquer território para editar manualmente seus limites.

 Deve existir zoom, arrastar mapa e seleção dos territórios.

 Ao finalizar, o usuário pode exportar o mapa em PNG e PDF.

Utilize uma interface moderna, minimalista e semelhante ao Google Maps.

O foco deste MVP é apenas gerar e editar os territórios no mapa.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/2828fe6f-bb27-4efd-baef-f7ba80e21c15).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
