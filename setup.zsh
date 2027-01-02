#!/usr/bin/env zsh

DOTFILES=${0:A:h}

print $DOTFILES/
for d in $DOTFILES/*
do
  dotfile=${d:t}
  # ignore self (this script).
  [[ $dotfile == ${0:t} ]] && continue

  from=$DOTFILES/$dotfile
  dest=~/.${dotfile//--//}
  mkdir -p ${dest:h}

  if [[ ! -e $dest ]]
  then ln -sfn $from $dest || exit 1
  elif [[ ${from:A} != ${dest:A} ]]
  then printf "Conflicting dotfile:\n %s -> %s\n" $from $dest >&2; exit 1
  fi
  print -- "  ${from//$DOTFILES\/} -> ${dest//$HOME/~}"
done

dot_keybindings=$DOTFILES/config/KeyBindings/DefaultKeyBinding.dict
lib_keybindings=~/Library/Keybindings/DefaultKeyBinding.dict
if [[ ! -f $lib_keybindings ]]
then
  print "Hard linking dotfile to $lib_keybindings."
  mkdir -p ${lib_keybindings:h}
  ln $dot_keybindings $lib_keybindings
elif [[ ! $lib_keybindings -ef $dot_keybindings ]]
then
  print "Hard linking $lib_keybindings to dotfile. Review changes from git."
  ln -f $lib_keybindings $dot_keybindings
fi
print -- "  ${dot_keybindings//$DOTFILES\/} <-> ${lib_keybindings//$HOME/~}"

case $( sysctl -n sysctl.proc_translated ) in
  0) __brew_path=/opt/homebrew/bin/brew ;;
  1) __brew_path=/usr/local/bin/brew ;;
esac

if [[ ! -f $__brew_path ]]
then
  print "Installing Homebrew.sh…"
  /bin/bash -c "$( curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh )"
  if [[ -f $__brew_path ]]
  then
    source $DOTFILES/zshenv
    source $DOTFILES/config/zshrc
    source $DOTFILES/config/zlogin

    print "Ignore brew setup instructions. Shell integration has been preconfigured."
    print "Installing brew bundle config/brew/basic-setup…"
    if ! brew bundle --file $DOTFILES/config/brew/basic-setup
    then
      print "Failed baseline brew installs." >&2
      print "brew bundle --file $DOTFILES/config/brew/basic-setup" >&2
      exit 1
    fi
  else
    print "Homebrew failed to install." >&2
    exit 1
  fi
else
  brew --version
  printf "brew prefix %s\n" $( brew --prefix )
  brew doctor
fi
